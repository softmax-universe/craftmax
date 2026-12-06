// @ts-check
// Private product owner for the pure away policy. No callback runtime import,
// raw result ingress, stored outbox, caller-selected epoch or speech authority.
import {randomUUID} from 'node:crypto';
import {initialAwayMemory,awayStep} from '../../minds/away/index.js';
import {filterLine} from '../../minds/reply-filter/index.js';
export class AwayBuildHost {
 #body;#context;#deliver;#custody;#memory;#queue=[];#running=false;#tasks=new Set();#closed=false;#fault;#started=false;
 constructor({body,context,deliver}){
  const c=context(body);
  if(!c?.online||!c.custody||!['mc.query','mc.goto','mc.take','mc.view_container','mc.place','mc.store','mc.reply','mc.stop'].every(op=>c.ops.includes(op)))throw Error('missing current away build authority');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;
  this.#memory=initialAwayMemory(body);
  this.#reduce({kind:'away.context',body,payload:{online:c.online,away_work:c.away_work}});
 }
 #current(){return !this.#closed&&this.#context(this.#body)?.custody===this.#custody;}
 #reduce(event){
  const out=awayStep(event,this.#memory);this.#memory=out.memory;
  if(out.discard)this.#queue=[];
  if(out.dropText)this.#queue=this.#queue.filter(a=>a.kind!=='mc.reply');
  this.#queue.push(...out.actions);this.#pump();
 }
 receive(message){
  if(this.#closed)return;
  if(!this.#current()){this.close();return;}
  if(message.params?.body!==this.#body){
   // Owner availability/class are shared across same-owner helpers. Their
   // positions/settings are not. Synchronize only this body's live authority.
   const c=this.#context(this.#body);
   if(c.online!==this.#memory.policy.online)this.#reduce({kind:'mc.state',body:this.#body,payload:{owner:{online:c.online,away_work:c.away_work}}});
   return;
  }
  if(['body.appeared','body.gone'].includes(message.method)){this.close();return;}
  if(message.method==='mc.state'){
   // Only authenticated state crosses this ingress. Never accept a caller's
   // result, instruction, setting or old summary as a reducer transition.
   const p=message.params.data;
   this.#reduce({kind:'mc.state',body:this.#body,payload:{pos:structuredClone(p.pos),owner:structuredClone(p.owner)}});
  }
 }
 start(job){
  if(this.#started||!this.#current()||!this.#context(this.#body).online||job?.kind!=='build')throw Error('away build admission rejected');
  this.#started=true;
  this.#reduce({kind:'job.start',body:this.#body,payload:{...structuredClone(job),id:randomUUID()}});
  return this.flush();
 }
 #admit(a){
  if(!this.#current())return false;
  const c=this.#context(this.#body),m=this.#memory;
  if(!c.online&&c.away_work!=='on')return false;
  if(a.kind==='mc.reply')return c.online&&this.#text(a)!==null;
  return (a.kind==='mc.stop'?m.core.stop?.action??m.core.stop:m.core.inFlight?.action)?.correlation_id===a.correlation_id;
 }
 #text(a){
  const m=this.#memory,j=m.core.job,p=m.policy,c=this.#context(this.#body);
  if(!c?.online||a.kind!=='mc.reply'||!j)return null;
  const n=new Set(j.completed??[]).size,total=j.placements?.length;
  if(!Number.isSafeInteger(total)||n>total||total>1000000)return null;
  const ordinary=j.status==='done'&&n===total&&a.payload.text===`Build complete: ${n} / ${total} cells verified.`;
  const summary=p.summary?.correlation_id===a.correlation_id&&p.summary.status==='attempted'
   &&p.summary.verified===n&&p.summary.total===total;
  if(!ordinary&&!summary)return null;
  // The reducer emits only closed labels/counts. Check the live semantic identity
  // above AND the reviewed vocabulary; no public text is ever accepted here.
  return filterLine(a.payload.text,{data_class:c.data_class,reply_chars:{minor:512,adult:512}},[],'template').decision==='allow'?a.payload.text:null;
 }
 #pump(){
  if(this.#running||this.#closed)return;
  this.#running=true;
  const task=(async()=>{
   while(this.#queue.length&&this.#current()){
    const a=this.#queue.shift();
    if(!this.#admit(a))continue;
    const r=await this.#deliver(a,this.#custody,()=>this.#admit(a));
    if(!this.#current())break;
    if(r.kind==='mc.result')this.#reduce(r);
   }
  })().catch(e=>{this.#fault=e;this.close();}).finally(()=>{this.#running=false;this.#tasks.delete(task);if(this.#queue.length)this.#pump();});
  this.#tasks.add(task);
 }
 async flush(){while(this.#tasks.size)await Promise.all([...this.#tasks]);if(this.#fault)throw this.#fault;}
 snapshot(){if(this.#fault)throw this.#fault;return structuredClone(this.#memory);}
 close(){this.#closed=true;this.#queue=[];}
}
