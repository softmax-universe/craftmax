// @ts-check
// Product-owned villager producer. Not the legacy send-callback runtime. The
// only input to receive() is AgentSession's private validated observation tap.
import {randomUUID} from 'node:crypto';
import {createVillagerMind} from '../../minds/villager/mind.js';
import {reviewedPackPolicy} from '../../minds/reply-filter/reviewed-pack.js';

export class VillagerHost {
  #mind; #memory; #bindings; #context; #deliver; #port; #questState;
  #pending=new Set(); #active=0; #closed=false; #fault=null; #outcomes=[];
  #observeStep; #timers=new Set();
  constructor({context,deliver,port,bindings,questState,observeStep}) {
    if(typeof port?.dispatch!=='function' || typeof questState!=='function')
      throw TypeError('explicit product villager setup required');
    this.#bindings=structuredClone(bindings);this.#port=port;
    this.#questState=questState;this.#context=context;this.#deliver=deliver;
    this.#observeStep=observeStep;
    this.#mind=createVillagerMind(reviewedPackPolicy());
    this.#memory=this.#mind.initialMemory(randomUUID());
  }
  #advance(event) {
    if(this.#fault)throw this.#fault;
    const input={...event,now:performance.now()},r=this.#mind.step(input,this.#memory);
    try {this.#observeStep?.(structuredClone(input),structuredClone(this.#memory),structuredClone(r));}
    catch(error){this.#fault=error;throw error;}
    this.#memory=r.memory;return r.actions;
  }
  receive(message,custody) {
    // Logical reducer deadlines do not cancel an unresolved backend dispatch.
    // Reserve before invoking any reentrant setup/port callback, and retain the
    // slot until the actual effect settles, even after click expiry or close.
    if(this.#closed || this.#active>=128 || message.method!=='villager.clicked')return;
    const {body,data,seq}=message.params, c=this.#context(body);
    if(!c || c.custody!==custody || c.click!==data.click || !Object.hasOwn(this.#bindings,body))return;
    this.#active++;
    try {
      const state=this.#questState(structuredClone(data.quest_state));
      const clicked={villager:this.#bindings[body],state,dataClass:data.data_class,
        owner:data.player,body,click:data.click,custody};
      const actions=this.#advance({kind:'villager.clicked',seq,payload:{body,villager:clicked.villager,
        player:clicked.owner,click:clicked.click,data_class:clicked.dataClass,quest_state:state}});
      const task=this.#effects(actions,clicked).catch(e=>{this.#fault=e;try{this.close();}catch{}});
      this.#pending.add(task);task.finally(()=>{this.#pending.delete(task);this.#active--;});
    } catch(e) {this.#active--;throw e;}
  }
  async #effects(actions,clicked) {
    for(const a of actions) {
      const c=this.#context(clicked.body);
      if(this.#closed || c?.custody!==clicked.custody || c.click!==clicked.click)return;
      if(a.kind==='llm.complete') {
        // Capture click/custody BEFORE model I/O. Even a valid recorded reply
        // cannot acquire a replacement click's authority after this await.
        const pending=this.#memory.pending.find(p=>p.id===a.correlation_id);
        let timer;
        const expire=()=>{
          this.#timers.delete(timer);if(this.#closed)return;
          try {this.#advance({kind:'clock'});if(performance.now()<pending.until)arm();}
          catch(error){this.#fault=error;try{this.close();}catch{}}
        };
        const arm=()=>{timer=setTimeout(expire,Math.max(1,Math.ceil(pending.until-performance.now())));this.#timers.add(timer);};
        if(pending)arm();
        try {
          const reply=await this.#port.dispatch(structuredClone(a));
          if(this.#fault)throw this.#fault;
          // Teardown may have sealed its diagnostic observer while I/O ran.
          if(this.#closed)return;
          if(reply?.kind!=='llm.reply' || reply.correlation_id!==a.correlation_id)
            throw Error('invalid villager model receipt');
          await this.#effects(this.#advance(reply),clicked);
        } finally {clearTimeout(timer);this.#timers.delete(timer);}
      } else if(a.kind==='villager.say' && performance.now()<a.until) {
        // The pure reducer flattens wire text, but its validated cache retains
        // the structured primary line/citations/optional role variant.
        const candidates=this.#memory.cache.flatMap(entry=>entry.replies);
        const reply=candidates.find(r=>r.villager_id===clicked.villager && r.lines.map(l=>l.text).join(' ')===a.payload.text);
        if(!reply)continue;
        const result=await this.#deliver(a,clicked.custody,{villager:clicked.villager,state:clicked.state,
          dataClass:clicked.dataClass,reply:structuredClone(reply)});
        this.#outcomes.push(result.kind==='mc.result'?{disposition:'receipt',status:result.payload.status,code:result.payload.code}
          :{disposition:'suppressed',reason:result.reason});
        if(this.#outcomes.length>128)this.#outcomes.shift();
      }
    }
  }
  async flush() {await Promise.all([...this.#pending]);if(this.#fault)throw this.#fault;return structuredClone(this.#outcomes);}
  snapshot() {if(this.#fault)throw this.#fault;return structuredClone(this.#memory);}
  close() {
    if(this.#closed){if(this.#fault)throw this.#fault;return;}
    try {this.#advance({kind:'session.closed'});}
    finally {this.#closed=true;for(const timer of this.#timers)clearTimeout(timer);this.#timers.clear();}
  }
}
