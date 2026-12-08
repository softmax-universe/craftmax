// Owned disposable Paper fixture only. Staff RCON is a trusted read capability,
// never model/guest input. Game actions still go through the ONE native Surface.
import {performance} from 'node:perf_hooks';
import {Rcon} from '../../../driver/src/rcon.mjs';
const bodyId=id=>/^h_[A-Za-z0-9_-]{1,126}$/.test(id??'');
const playerId=id=>/^p_[A-Za-z0-9_-]{1,126}$/.test(id??'');
const uuid=id=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id??'');
const location=p=>uuid(p?.world)&&['x','y','z'].every(k=>Number.isFinite(p.pos?.[k]));
const PREFIX='villager-observation: ';
const TTL=2500;

export function parsePaperObservation(raw,body,sentAt,now=performance.now()) {
  if(!bodyId(body)||typeof raw!=='string'||Buffer.byteLength(raw)>131072||!raw.startsWith(PREFIX)||
      !Number.isFinite(sentAt)||sentAt>now||now>=sentAt+TTL)throw Error('unavailable Paper observation');
  let s;try{s=JSON.parse(raw.slice(PREFIX.length));}catch{throw Error('invalid Paper observation');}
  if(s.body!==body||!uuid(s.session)||!uuid(s.generation)||!location(s.location)||
      !Array.isArray(s.players)||s.players.length>256||s.players.some(p=>!playerId(p.id)||
        !['minor','adult'].includes(p.data_class)||p.online!==true||!location(p.location))||
      new Set(s.players.map(p=>p.id)).size!==s.players.length)throw Error('invalid Paper observation');
  // Project fields, never preserve unrelated staff payloads. Request SEND time
  // is conservative: RCON latency cannot create extra observation lifetime.
  return {session:s.session,snapshot:{generation:s.generation,validUntil:sentAt+TTL,
    location:structuredClone(s.location),players:s.players.map(p=>({id:p.id,name:typeof p.name==='string'?p.name:null,data_class:p.data_class,
      online:true,location:structuredClone(p.location),
      looking_at:bodyId(p.looking_at)?p.looking_at:null,
      looking_block:p.looking_block&&['x','y','z'].every(k=>Number.isSafeInteger(p.looking_block[k]))?structuredClone(p.looking_block):null,
      helpers:Array.isArray(p.helpers)&&p.helpers.length<=4?p.helpers.filter(h=>bodyId(h.body)&&location(h.location)).map(h=>structuredClone(h)):[]})),click:null}};
}

export class PaperObservations {
  #rcon;#bodies;#samples=new Map();#clicks=new Map();#session=null;#live=true;#attached=false;
  #timer;#client;#onLoss;#lastEventSeq=-1;#eventsStarted=false;#bootstrapUntil=0;
  #helpers=new Map();#listeners=new Set();
  static async connect({host='127.0.0.1',port,password,bodies}) {
    // This is intentionally NOT a production remote staff discovery service.
    if(host!=='127.0.0.1')throw Error('owned loopback Paper required');
    const rcon=await Rcon.connect({host,port,password,timeoutMs:2000});
    try{return new PaperObservations({rcon,bodies});}catch(error){rcon.close();throw error;}
  }
  constructor({rcon,bodies}) {
    if(typeof rcon?.run!=='function'||typeof rcon?.close!=='function'||!Array.isArray(bodies)||
        bodies.length!==5||bodies.some(b=>!bodyId(b))||new Set(bodies).size!==5)
      throw Error('five trusted Paper body bindings required');
    this.#rcon=rcon;this.#bodies=[...bodies];
  }
  snapshot(body) {
    const s=this.#samples.get(body);
    if(!this.#live||!s)return null;
    const result=structuredClone(s),click=this.#clicks.get(body);
    if(click&&click.validUntil>performance.now())result.click={...click,validUntil:Math.min(click.validUntil,s.validUntil)};
    return result;
  }
  // One authenticated event consumer, synchronous local fan-out. Helper state
  // is change-driven (not a fabricated TTL heartbeat) and never crosses sessions.
  helperSnapshot(body) {
    if(!this.#live||this.#client?.closed||this.#client?.closing)return null;
    return structuredClone(this.#helpers.get(body)??null);
  }
  helperByName(name) {
    if(!this.#live)return null;
    return structuredClone([...this.#helpers.values()].find(s=>s.name===name)??null);
  }
  subscribe(receive) {
    if(!this.#live||typeof receive!=='function')throw Error('invalid event observer');
    this.#listeners.add(receive);return ()=>this.#listeners.delete(receive);
  }
  #helperEvent(method,body,data) {
    if(method==='body.appeared') {
      if(this.#helpers.has(body)||this.#helpers.size>=3||!['allay','golem'].includes(data.kind)||
          !playerId(data.owner?.player)||data.owner.online!==true)throw Error('invalid helper generation');
      this.#helpers.set(body,{body,name:data.name,owner:data.owner.player,class:data.kind,online:true,pos:structuredClone(data.pos)});
    } else if(method==='body.gone')this.#helpers.delete(body);
    else if(method==='mc.state'&&this.#helpers.has(body)) {
      const s=this.#helpers.get(body);s.online=data.owner?.online===true;s.pos=structuredClone(data.pos);
    }
  }
  attach(client,onLoss) {
    if(this.#attached||!this.#live||typeof onLoss!=='function')throw Error('observation attachment invalid');
    this.#attached=true;this.#client=client;this.#onLoss=onLoss;
    this.#timer=setTimeout(()=>{void this.#poll();},0);
    return ()=>{this.#onLoss=null;this.close();};
  }
  #fail() {
    if(!this.#live)return;
    // Never forward RCON errors containing a command/body into public logs.
    this.close();
  }
  async #poll() {
    try {
      if(!this.#live)return;
      if(this.#client.closed||this.#client.closing||this.#client.violations.length)throw Error('adapter lost');
      if(!this.#client.hello){this.#timer=setTimeout(()=>{void this.#poll();},25);return;}
      if(this.#bootstrapUntil===0)this.#bootstrapUntil=performance.now()+2500;
      if(!this.#eventsStarted){this.#eventsStarted=true;void this.#hearEvents();}
      for(const body of this.#bodies) {
        if(!this.#live)return;
        const sent=performance.now();
        const raw=await this.#rcon.run(`cmvillager observe ${body}`);
        if(!this.#live)return;
        // Hello is delivered before Paper's main-thread opened callback. Before
        // ANY sample is admitted, permit only bounded unavailable-startup reads
        // to retry. No observation or action authority exists during this gap.
        if(this.#session===null&&raw.trim()==='villager-observation: unavailable'&&performance.now()<this.#bootstrapUntil) {
          this.#timer=setTimeout(()=>{void this.#poll();},100);return;
        }
        const {session,snapshot}=parsePaperObservation(raw,body,sent);
        if(!uuid(this.#client.hello.session)||session!==this.#client.hello.session)throw Error('observation/action session mismatch');
        if(this.#session!==null&&this.#session!==session)throw Error('adapter session replaced');
        const before=this.#samples.get(body);
        if(before&&(before.generation!==snapshot.generation||before.validUntil<=performance.now()))throw Error('body generation/continuity lost');
        this.#session=session;this.#samples.set(body,snapshot);
      }
      if(this.#live)this.#timer=setTimeout(()=>{void this.#poll();},100);
    }catch{this.#fail();}
  }
  async #hearEvents() {
    while(this.#live) {
      try {
        // Drain authenticated non-RPC events too; retaining the helper's full
        // mc.state history in Connector.inbox would make the shared host grow.
        const event=await this.#client.next(m=>typeof m.method==='string'&&m.id===undefined,{timeoutMs:1000});
        if(!this.#live)return;
        const {seq,body,data}=event.params;
        if(!Number.isSafeInteger(seq)||seq<=this.#lastEventSeq)throw Error('replayed adapter event');
        this.#lastEventSeq=seq;
        this.#helperEvent(event.method,body,data);
        for(const receive of this.#listeners)receive(structuredClone(event));
        if(event.method!=='villager.clicked')continue;
        if(!this.#bodies.includes(body))continue;
        if(data.villager!==body||!playerId(data.player)||typeof data.click!=='string'||!data.click.length||data.click.length>128)
          throw Error('invalid click');
        // This is only a bounded cache, not a claim about the server's
        // remaining window. The adapter MUST independently validate current
        // session, expiry and one-use consumption at final speech dispatch.
        this.#clicks.set(body,{player:data.player,token:data.click,validUntil:performance.now()+2500});
      }catch(error){
        if(!this.#live)return;
        if(!/^no matching message within 1000 ms$/.test(error.message)){this.#fail();return;}
      }
    }
  }
  close() {
    if(!this.#live)return;
    this.#live=false;
    const loss=this.#onLoss;this.#onLoss=null;
    // Explicit source close is authority loss too. Fence the shared actuator
    // synchronously before retiring the observation channel or clearing state.
    try {loss?.(Error('Paper observation authority lost'));}
    finally {clearTimeout(this.#timer);this.#samples.clear();this.#clicks.clear();this.#helpers.clear();this.#listeners.clear();this.#rcon.close();}
  }
}
