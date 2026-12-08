// @ts-check
// Private recorded-owner basement lifecycle. No public reducer/event/receipt API.
// Endpoint migration remains separate: this host never resumes a departed body.
import {randomUUID} from 'node:crypto';
import {initialMemory,step,heard,dispatchable,lines} from '../../minds/basement-owner/index.js';
import {filterLine} from '../../minds/reply-filter/index.js';
const clone=structuredClone;
export class BasementMindHost {
 #body;#context;#deliver;#port;#custody;#memory;#closed=false;#fault;
 #tasks=new Set();#text=Promise.resolve();#observe;#calls=0;
 constructor({body,context,deliver,port,claim,params,reach=4,observeTransition}){
  const c=context(body);
  if(!c?.custody||c.villager||c.capabilities?.moves!=='walk'||!c.pos
   ||!port||typeof port.dispatch!=='function')throw Error('authenticated walking body and scripted/recorded port required');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#port=port;
  this.#custody=c.custody;this.#observe=observeTransition;
  this.#memory=initialMemory(body,c.owner,{session:randomUUID().slice(0,8),helper_name:c.name,ops:clone(c.ops),params:clone(params),
   basement:{claim:clone(claim),pos:clone(c.pos),capabilities:{moves:c.capabilities.moves,
    inventory_stacks:c.capabilities.inventory_stacks,reach}}},clone(c.policy));
 }
 #current(){return !this.#closed&&this.#context(this.#body)?.custody===this.#custody;}
 #advance(event){
  if(!this.#current()){this.close();return;}
  const before=this.#memory,out=step(event,before);
  try{this.#observe?.(clone(event),clone(before),clone(out));}
  catch(error){this.#fault=error;this.close();throw error;}
  if(!this.#current())return;
  this.#memory=out.memory;
  // Independent physical continuations must not wait on a text receipt. Each
  // dispatch still proves its exact current private reducer identity at effect.
  for(const action of out.actions){
   const run=()=>this.#effect(action);
   const pending=action.kind==='mc.reply'?this.#text.then(run):Promise.resolve().then(run);
   if(action.kind==='mc.reply')this.#text=pending.catch(()=>{});
   const task=pending.catch(error=>{this.#fault=error;this.close();}).finally(()=>this.#tasks.delete(task));
   this.#tasks.add(task);
  }
 }
 receive(message,custody){
  if(message.params?.body!==this.#body||this.#closed)return;
  if(custody!==this.#custody||['body.gone','body.appeared','body.departed'].includes(message.method)){this.close();return;}
  if(!this.#current()){this.close();return;}
  if(message.method==='mc.heard'){
   const c=this.#context(this.#body),data=message.params.data;
   if(data.player!==c.owner||data.data_class!==c.policy.data_class)return;
   this.#advance(heard(message,`heard:${message.params.seq}`));
  }else if(message.method==='mc.state')this.#advance({kind:'mc.state',body:this.#body,payload:clone(message.params.data)});
  // Public mc.result/llm.reply notifications never enter this controller.
 }
 async #effect(original){
  const a=clone(original),admit=()=>this.#current()&&dispatchable(a,this.#memory);
  if(!admit())return;
  if(a.kind==='llm.complete'){
   if(this.#calls++)throw Error('basement model request budget exhausted');
   let timer;
   try{
    const event=await Promise.race([Promise.resolve().then(()=>this.#port.dispatch(clone(a))),
     new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('basement recorded/scripted port timeout')),2000);})]);
    if(admit()&&event?.kind==='llm.reply'&&event.correlation_id===a.correlation_id)
     this.#advance({...clone(event),body:this.#body});
   }finally{clearTimeout(timer);}
   return;
  }
  if(a.kind==='mc.reply'){
   const j=this.#memory.core.job,moved=this.#memory.core.haul?.job?.moved??0;
   const reviewed=a.payload.text===lines.ack&&this.#memory.started
    ||a.payload.text===lines.done&&j?.status==='done'&&j.cleared===138&&moved===138
    ||a.payload.text===lines.help&&this.#memory.status==='needs-help'
    ||a.payload.text===lines.stop&&this.#memory.cancelled
    ||a.payload.text===(j?`Basement blocks cleared: ${j.cleared}/138; dirt delivered: ${moved}/138.`:'No game job is running.');
   const c=this.#context(this.#body);
   if(!reviewed||filterLine(a.payload.text,c.policy,[],'template').text!==a.payload.text)return;
  }
  if(!admit())return;
  const event=await this.#deliver(a,this.#custody,admit);
  if(event.kind==='mc.result'&&this.#current())this.#advance(event);
 }
 snapshot(){if(this.#fault)throw this.#fault;return clone(this.#memory);}
 async flush(){while(this.#tasks.size)await Promise.all([...this.#tasks]);if(this.#fault)throw this.#fault;}
 close(){this.#closed=true;}
}
