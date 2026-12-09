// Trusted local orchestration only. Native releases work; this parent owns its
// one-use actuator fence. Physical futures NEVER hold the native IPC lane.
import {randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {MinecraftSurface,HELPER_PIN} from '../../../connector/runtime/minecraft-surface.mjs';
const id=()=>randomBytes(16).toString('hex');
const tuple=['request','owner','executor','turn','call','epoch','deadline'];
const exact=(a,b)=>tuple.every(k=>a[k]===b[k]);
export class HelperSurface {
  #config;#helper;#client;#source;#onLoss;#complete;#live=true;#work=new Map();#seen=new Set();#parents=new Map();#clock;#lastNow=0;#detach;#timer;
  constructor({helper,client,observations,onLoss,onCompletion=()=>{}}) {
    this.#helper=helper;this.#client=client;this.#source=observations;this.#onLoss=onLoss;this.#complete=onCompletion;
    const c=structuredClone(helper.config);
    if(!c?.owner||!c.executor||!Array.isArray(c.bodies)||!c.bodies.length||c.bodies.length>3||
        new Set(c.bodies.map(b=>b.body)).size!==c.bodies.length||c.bodies.some(b=>!b.actuator||b.actuator===c.executor))
      throw Error('invalid native helper provisioning');
    this.#config=c;
    this.#detach=observations.subscribe(event=>{
      if(!this.#live)return;
      const {body,data}=event.params;
      if(!c.bodies.some(b=>b.body===body))return;
      if(!this.current(body)){this.#fail(Error('helper observation authority lost'));return;}
      if(event.method==='mc.heard'&&data.player===c.player) {
        const name=this.#source.helperSnapshot(body)?.name?.replace(/^\[AI\] /,'');
        let command=data.text;
        if(name&&typeof command==='string'&&command.slice(0,name.length).toLowerCase()===name.toLowerCase()&&/^(?:[,:]\s*|\s+)/.test(command.slice(name.length)))
          command=command.slice(name.length).replace(/^(?:[,:]\s*|\s+)/,'');
        if(['menu','follow','stop','status','come here'].includes(command))
          void this.command(command,body,data.owner_pos).catch(error=>this.#fail(error));
      }
    });
    // Deadline expiry is independent of held physical futures and native IPC.
    this.#timer=setInterval(()=>{
      if(!this.#live)return;
      if(c.bodies.some(b=>!this.current(b.body))||[...this.#work.values()].some(w=>this.#now()>=w.assigned.deadline))
        this.#fail(Error('helper custody/deadline expired'));
    },50);
  }
  current(body) {
    const b=this.#config.bodies.find(b=>b.body===body),s=this.#source.helperSnapshot(body);
    return this.#live&&!!b&&!!s&&s.owner===this.#config.player&&s.class===b.class&&s.online===true;
  }
  #now(){
    if(!this.#clock)throw Error('helper clock unavailable');
    this.#lastNow=Math.max(this.#lastNow,this.#clock.time+Math.ceil((performance.now()-this.#clock.sent)*1000));
    return this.#lastNow; // recalibration never renews a missed deadline
  }
  #fail(error){if(!this.#live)return;this.fence();this.#onLoss(error);}
  fence(){
    if(!this.#live)return;
    this.#live=false;clearInterval(this.#timer);this.#detach?.();
    for(const w of this.#work.values())w.live=false;
    for(const p of this.#parents.values())p.reject(Error('helper actuator retired'));
    this.#parents.clear();
  }
  async command(command,body,at) {
    if(!this.current(body)||!['menu','follow','stop','status','come here','build-shelter','gather-wood','scout-stash'].includes(command))throw Error('helper command unavailable');
    // Calibrate conservatively from SEND time, never receipt time. Native clock
    // and Surface deadline share an epoch without tolerance or liveness widening.
    const sent=performance.now(),clock=await this.#helper.exchange({op:'clock'});
    if(!Number.isSafeInteger(clock.logical_time_us))throw Error('invalid helper clock');
    this.#clock={time:clock.logical_time_us,sent};
    if(!this.current(body))throw Error('helper custody lost');
    if(this.#parents.size>=24&&command!=='stop')throw Error('helper parent queue full');
    const correlation=id(),intent={request:id(),owner:this.#config.owner,executor:this.#config.executor,
      body:'h_helper',target:'owner-seat',turn:id(),call:id(),epoch:1,deadline:this.#now()+30_000_000,
      catalog:HELPER_PIN,kind:'minecraft.helper.command',payload:{command,body,...(['come here','build-shelter','gather-wood','scout-stash'].includes(command)?{at:structuredClone(at)}:{}),...(command==='build-shelter'?{block:'minecraft:oak_planks'}:{})}};
    let resolve,reject;const done=new Promise((a,b)=>{resolve=a;reject=b;});
    // Attach a rejection handler even while awaiting native admission.
    done.catch(()=>{});this.#parents.set(correlation,{resolve,reject,intent:structuredClone(intent)});
    try{this.#process(await this.#helper.exchange({op:'command',intent,correlation_id:correlation}));}
    catch(error){this.#fail(error);throw error;}
    return done;
  }
  #process(response) {
    if(!this.#live)return;
    if(!Array.isArray(response.cancelled)||!Array.isArray(response.assigned)||!Array.isArray(response.completions))throw Error('invalid native helper output');
    // ALL exact native cancellations invalidate queued/last-hop admission before
    // ANY newly released work starts. Already-sent work is stopped only by the
    // native-released mc.stop, whose actual receipt is independently returned.
    for(const cancellation of response.cancelled) {
      const w=this.#work.get(cancellation.request);
      if(!w||!exact(w.assigned,cancellation))throw Error('foreign native cancellation');
      w.live=false;this.#work.delete(cancellation.request);
    }
    for(const completion of response.completions) {
      const p=this.#parents.get(completion.correlation_id);
      if(!p||!exact(p.intent,completion.report)||!['succeeded','failed','cancelled'].includes(completion.report.status))throw Error('foreign helper completion');
      this.#parents.delete(completion.correlation_id);
      p.resolve(structuredClone(completion));this.#complete(structuredClone(completion));
    }
    for(const assigned of response.assigned) {
      const b=this.#config.bodies.find(b=>b.body===assigned.body);
      if(!b||this.#seen.has(assigned.request)||this.#seen.size>=65536||this.#work.size>=27)throw Error('unknown/duplicate native child');
      this.#seen.add(assigned.request);
      const w={assigned:structuredClone(assigned),live:true};this.#work.set(assigned.request,w);
      const surface=new MinecraftSurface({binding:{type:'helper',owner:this.#config.executor,executor:b.actuator,body:b.body,target:b.target},
        helperCommands:true,client:this.#client,now:()=>this.#now(),current:()=>w.live&&this.current(b.body),locate:()=>null});
      void surface.executeAssigned(assigned).then(async({report})=>{
        // Cancelled/retired futures cannot re-enter the native report lane.
        if(!this.#live||!w.live)return;
        const response=await this.#helper.exchange({op:'complete',report},{admit:()=>this.#live&&w.live&&this.current(b.body)});
        if(!this.#live||response===null)return;
        this.#work.delete(assigned.request);this.#process(response);
      }).catch(error=>this.#fail(error));
    }
  }
}
