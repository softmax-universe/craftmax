// @ts-check
// Trusted bounded roof controller. Pure decisions commit only after observation.
import {randomUUID} from 'node:crypto';
import {roofInitialMemory,roofPlan,roofTransition} from './roof-transition.mjs';
export class RoofHost {
 #body; #context; #deliver; #custody; #closed=false; #started=false; #mode;
 #memory; #observe; #observing=false; #fault;
 constructor({body,context,deliver,mode='required',observeTransition=undefined}) {
  const c=context(body);
  if(!c?.custody||c.villager)throw Error('missing roof authority');
  this.#memory=roofInitialMemory(body,mode);this.#observe=observeTransition;
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;this.#mode=mode;
 }
 receive(message,custody){if(message.params?.body===this.#body&&(custody!==this.#custody||['body.gone','body.appeared'].includes(message.method)))this.close();}
 #current=()=>!this.#closed&&this.#context(this.#body)?.custody===this.#custody;
 #advance(event){
  if(this.#observing){this.#closed=true;throw this.#fault=Error('reentrant roof observer');}
  if(this.#fault)throw this.#fault;
  const out=roofTransition(event,this.#memory);
  try{
   this.#observing=true;
   const observed=this.#observe?.(structuredClone(event),structuredClone(this.#memory),structuredClone(out));
   if(observed&&typeof observed.then==='function'){Promise.resolve(observed).catch(()=>{});throw Error('roof observer must be synchronous');}
   if(this.#fault)throw this.#fault;
   this.#memory=out.memory;return out.actions;
  }catch(error){this.#closed=true;this.#fault=error;throw error;}
  finally{this.#observing=false;}
 }
 async start() {
  if(this.#observing){this.#closed=true;this.#fault=Error('reentrant roof observer');throw this.#fault;}
  if(this.#started||!this.#current())throw Error('roof controller unavailable');
  this.#started=true;
  const ops=this.#context(this.#body).ops;
  for(const op of ['mc.goto','mc.take','mc.place','mc.reply',...(this.#mode==='optional'?['mc.fill_area']:[])])
   if(!ops.includes(op))throw Error(`roof requires advertised ${op}`);
  const start=performance.now(),outcomes=[];
  while(this.#memory.index<roofPlan(this.#mode).length){
   if(!this.#current())throw Error('roof custody lost');
   const [action]=this.#advance({kind:'roof.request',body:this.#body,payload:{correlation_id:`roof-${randomUUID()}`}});
   if(!this.#current())throw Error('roof custody lost');
   const event=await this.#deliver(action,this.#custody,this.#current);
   if(!this.#current()||event.kind!=='mc.result')throw Error('roof action superseded');
   this.#advance({kind:'roof.receipt',body:this.#body,payload:event});
   // Reporting history is not decision state; the tape already retains each
   // complete receipt. Do not re-copy/re-hash it on every later transition.
   outcomes.push({op:action.kind,args:structuredClone(action.payload),result:structuredClone(event.payload)});
   if(event.payload.status!=='done')throw Error(`roof ${action.kind}: ${event.payload.status}/${event.payload.code}`);
  }
  return {trips:4,units:200,wallMs:performance.now()-start,changed:structuredClone(this.#memory.changed),outcomes,mode:this.#mode};
 }
 close(){
  if(this.#observing){this.#closed=true;this.#fault=Error('reentrant roof observer');return;}
  if(this.#closed)return;
  this.#closed=true;
  // Receive callbacks must never throw; preserve observer faults for the owner.
  try{this.#advance({kind:'roof.close',body:this.#body});}catch(error){this.#fault=error;}
 }
}
