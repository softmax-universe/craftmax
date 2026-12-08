// Host integration for observed jobs. No offline queue and no network retries.
import {CustodiedJobRuntime} from '../../minds/memory/custody.js';
import {setTimeout as sleep} from 'node:timers/promises';

/** One supervisor-owned helper writer. `context` returns authenticated current
 * {owner, admission}; `authorize` synchronously rechecks every action. This is a
 * reference host seam, not an owner/custody discovery or distributed lease service.
 * The caller must retire the previous dispatcher before constructing a successor. */
export class JobCustody {
  #connector; #runtime; #context; #body; #route; #closed=false; #fault;
  #notification; #status; #dispatch; #authorize; #readStock;
  constructor({connector,root,body,context,authorize,deliver,readStock}) {
    if(typeof context!=='function' || typeof authorize!=='function')throw TypeError('trusted context and authority required');
    this.#connector=connector;this.#body=body;this.#context=context;
    this.#authorize=authorize;
    this.#readStock=readStock;
    this.#runtime=new CustodiedJobRuntime(root,body,{authorize:(a,s)=>this.#current() && authorize(a,s)===true});
    this.#dispatch=deliver ?? (async (a,admit)=>{
      const deadline=performance.now()+10_000;
      let r;
      do {
        r=await connector.act(a.kind,body,a.payload,{admit,safetyStop:a.kind==='mc.stop'});
        // A local pacing refusal certifies NO send. Wait boundedly for admission,
        // never retry a network send, adapter refusal or uncertain delivery.
        if(r.source!=='local' || r.result?.code!=='paced' || performance.now()>=deadline)break;
        await sleep(25);
      } while(true);
      if(r.source!=='adapter')throw Error(`uncertain job delivery: ${r.result?.code ?? 'protocol'}`);
      return {kind:'mc.result',body,correlation_id:a.correlation_id,payload:r.result};
    });
    this.#notification=({message})=>{
      if(message.params?.body!==body || this.#closed)return;
      try {
        if(message.method==='body.gone')this.#interrupt('body.gone');
        else if(message.method==='body.appeared')this.#interrupt();
        else if(message.method==='mc.state' && this.#runtime.connected)this.#runtime.observe(message.params.data);
      } catch(error){this.#fault=error;}
    };
    this.#status=()=>{if(this.#route && !this.#current())this.#interrupt();};
    connector.on('notification',this.#notification);connector.on('status',this.#status);
  }
  #current() {
    const route=this.#connector.routes.get(this.#body);
    return !this.#closed && route && this.#route && route.server===this.#route.server
      && route.generation===this.#route.generation;
  }
  #interrupt(kind='transport.disconnected') {
    this.#route=null;
    if(this.#runtime.connected || kind==='body.gone' && !this.#runtime.snapshot().recoveryTerminal)this.#runtime.interrupt(kind);
  }
  #owner(player) {
    if(!this.#current())throw Error('current owner authority required');
    const context=this.#context(this.#body);
    if(!this.#current() || context?.owner!==player)throw Error('current owner authority required');
    return context;
  }
  connect() {
    if(this.#closed)throw Error('job host closed');
    const route=this.#connector.routes.get(this.#body),c=this.#context(this.#body);
    if(!route || !c?.owner || !c.admission)throw Error('fresh authenticated route and custody required');
    if(this.#route)this.#interrupt();
    this.#route=structuredClone(route);
    return this.#runtime.connect(c.admission);
  }
  admit(player,contextEvent,job) {
    this.#owner(player);
    this.#runtime.accept({...structuredClone(contextEvent),body:this.#body});
    return this.#runtime.accept({kind:'job.start',body:this.#body,payload:structuredClone(job)});
  }
  /** The host grounds/validates model output, never grants model-selected acts.
   * Capture epoch before inference, then recheck both epoch and owner at admission.
   * A delayed completion after pause/cancel/reconnect is a disposition, not work. */
  async admitGrounded(player,ground,contextEvent) {
    this.#owner(player);
    const epoch=this.#runtime.status().epoch,route=this.#route;
    const job=await ground();
    if(!this.#current() || this.#route!==route
      || this.#runtime.status().epoch!==epoch)return {disposition:'superseded'};
    this.#owner(player);
    if(!this.#current() || this.#route!==route || this.#runtime.status().epoch!==epoch)return {disposition:'superseded'};
    this.#runtime.accept({...structuredClone(contextEvent),body:this.#body});
    this.#runtime.accept({kind:'job.start',body:this.#body,payload:structuredClone(job)});
    return {disposition:'admitted'};
  }
  pause(player) {this.#owner(player);return this.#runtime.pause();}
  resume(player) {const c=this.#owner(player);return this.#runtime.resume(c.admission);}
  cancel(player) {this.#owner(player);return this.#runtime.cancel();}
  status(player) {this.#owner(player);return this.#runtime.status();}
  /** Read an already observed host projection; never issue an adapter query.
   * Queries also publish mc.state, which could otherwise advance the job even
   * when their result is detached. The trusted reader must be synchronous and
   * side-effect-free, with explicit freshness/availability in its projection. */
  async stock(player) {
    this.#owner(player);const route=this.#route;
    if(typeof this.#readStock!=='function')throw Error('stock observation unavailable');
    const r=this.#readStock(this.#body);
    this.#owner(player);
    if(this.#route!==route || !r || typeof r.then==='function')throw Error('stock observation unavailable');
    return structuredClone(r);
  }
  snapshot() {return this.#runtime.snapshot();}
  async drain() {
    if(this.#fault)throw this.#fault;
    if(!this.#current())throw Error('fresh route required');
    return this.#runtime.drain(a=>{
      const epoch=this.#runtime.status().epoch,route=this.#route;
      return this.#dispatch(a,()=>{
        if(!this.#current() || this.#route!==route || this.#runtime.status().epoch!==epoch)return false;
        if(this.#authorize(structuredClone(a),this.#runtime.snapshot())!==true)return false;
        // Authority hooks may synchronously pause/cancel or replace the route.
        // Their return value cannot authorize work retired during that callback.
        const valid=()=>this.#current() && this.#route===route && this.#runtime.status().epoch===epoch
          && this.#runtime.snapshot().outbox.some(p=>p.correlation_id===a.correlation_id);
        return valid() ? valid : false;
      });
    });
  }
  close() {
    if(this.#closed)return;
    this.#interrupt();this.#closed=true;
    this.#connector.off('notification',this.#notification);this.#connector.off('status',this.#status);
  }
}
