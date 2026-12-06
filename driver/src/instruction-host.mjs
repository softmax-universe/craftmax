// @ts-check
// Private authenticated owner-chat controllers. Port is supplied by the host;
// this module selects no provider/model and never accepts reducer envelopes.
import {randomUUID} from 'node:crypto';
import {initialMemory as programMemory,step as programStep} from '../../minds/programs/owner.js';
import {initialMemory as repliesMemory,step as repliesStep,heard as repliesHeard} from '../../minds/replies/index.js';
import {OwnerLimitedRuntime} from '../../minds/limits/index.js';
import {ownerInstruction} from '../../minds/instructions/index.js';
import {filterLine,rules} from '../../minds/reply-filter/index.js';
const clone=structuredClone;
const fixed=new Set([
 'I cannot help with that instruction.','I could not read a safe job.',
 'I still need a clear place. Please start a new instruction.',
 'That place is outside your claim.','That job is not available.',
 'That material or count is not supported.','That move is impossible or too large.',
 'That region is invalid or too large.','The source block does not match.',
 'The next action is no longer allowed by your claim or capabilities.',
 'I cannot replace the job until stopping is confirmed.',
 'That come instruction is not available or safe.',
 'The queued instruction is no longer allowed.','That program is no longer allowed.',
 'The program is no longer allowed.','That program is not allowed by your claim or kit.',
 'The instruction ledger is full.','The program admission ledger is full.',
 'I could not read a safe program.','I will replace the job when the current act finishes.',
 'Stopping is not confirmed. I will not start another act.',
 'The program reached its step budget.','The program reached its per-event budget.',
 'That exact action previously failed.','I need an observed condition before choosing a branch.',
 'The action is stuck. Please choose a new program.',
 'I am replacing the previous job with this instruction.',
 'I am replacing your previous helper job after it stops.',
 'I am stopping the job.',
 'Give me a moment. You have reached your helper request limit; please try again later.'
]);
const inside=(p,c)=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=c?.min?.[k]&&p[k]<=c?.max?.[k]);
function setup(binding,c,mode){
 const {claim,named_places={},allowed_blocks=[],capabilities=['move-block']}=binding;
 if(!c?.custody||c.villager||!inside(claim?.min,claim)||!inside(claim?.max,claim)
   ||!Array.isArray(allowed_blocks)||allowed_blocks.some(b=>typeof b!=='string'||!/^minecraft:[a-z_]+$/.test(b))
   ||!Array.isArray(capabilities)||capabilities.some(k=>!['move-block',...(mode==='program'?['come']:[])].includes(k)))throw Error('invalid trusted instruction context');
 const needed={'move-block':['mc.goto','mc.dig','mc.place'],come:['mc.goto']};
 if(capabilities.some(k=>needed[k].some(op=>!c.ops.includes(op))))throw Error('instruction capability not advertised');
 return {claim:clone(claim),named_places:clone(named_places),allowed_blocks:clone(allowed_blocks),capabilities:clone(capabilities),acts:[...c.ops]};
}
function machine(m){return m.machine??m.grounding?.core??m.core;}
function semantic(a,m,mode){
 const text=a.payload?.text,j=machine(m)?.job;
 if(mode==='replies')return m.pending?.[a.correlation_id]?.text===text?text:null;
 if(text===rules.templates.ack&&j?.status==='running')return text;
 if(text==='I will come to the checked place in your claim.'&&j?.status==='running'&&m.outcome?.kind==='come')return text;
 if(text==='The observed world matches the job goal.'&&mode==='program'&&j?.status==='done')return text;
 if(text===rules.templates.done&&mode==='limits'&&j?.status==='done'&&j.dug&&j.cursor===j.plan.length)return text;
 if(text?.startsWith('Which source and destination should I use?')&&m.clarification)return rules.templates.ask;
 if(text==='Which place should I come to?'&&m.clarification)return text;
 if(text?.startsWith('Job status: '))return mode==='program'?`Program status: ${j?.status??'idle'}.`:
   j?`Blocks placed: ${j.status==='done'?1:0}/1; source dug: ${j.dug?1:0}/1.`:'No game job is running.';
 if(text==='I can move one block or come to a checked place in your claim.'||text==='I can move one block between two places inside your claim.')return text;
 if(fixed.has(text))return text;
 if(mode==='limits'&&j?.status==='needs-help')return rules.templates.stuck;
 return null;
}
class InstructionMindHost {
 #mode;#context;#deliver;#port;#runtime;#memories=new Map();#bindings=new Map();#session=randomUUID();
 #closed=false;#tasks=new Set();#fault;#models=0;#text=Promise.resolve();#turns=new Map();#observeTransition;
 constructor({mode,bindings,context,deliver,port,config,metricsKey,observeTransition=undefined}){
  if(observeTransition&&mode==='program')throw Error('program capture unsupported');
  this.#observeTransition=observeTransition;
  if(!port||typeof port.dispatch!=='function'||!Array.isArray(bindings)||!bindings.length||bindings.length>16)throw Error('recorded/scripted port and bounded bindings required');
  this.#mode=mode;this.#context=context;this.#deliver=deliver;this.#port=port;
  if(mode==='limits')this.#runtime=new OwnerLimitedRuntime({config,metricsKey});
  for(const b of bindings){
   if(this.#bindings.has(b.body))throw Error('duplicate instruction body');
   const c=context(b.body),trusted=setup(b,c,mode);this.#bindings.set(b.body,{custody:c.custody,owner:c.owner,dataClass:c.policy.data_class});
   if(mode==='limits')this.#runtime.register(b.body,c.owner,trusted);
   else this.#memories.set(b.body,mode==='replies'
     ?repliesMemory(b.body,c.owner,trusted,{...c.policy,helper_name:c.name,grounding_text_mode:'reviewed-product'})
     :programMemory(b.body,c.owner,trusted));
  }
 }
 #memory(body){return this.#runtime?this.#runtime.memory(body):this.#memories.get(body);}
 receive(message,custody){
  const body=message.params?.body,b=this.#bindings.get(body);if(!b||this.#closed)return;
  if(custody!==b.custody||['body.gone','body.appeared'].includes(message.method)){this.close();return;}
  if(message.method==='mc.heard'){
   if(message.params.data.player!==b.owner||message.params.data.data_class!==b.dataClass)return;
   this.#turns.set(body,(this.#turns.get(body)??0)+1);
   // Only the current authenticated helper name may prefix an emergency stop.
   // Do not make physical cancellation depend on a model or instruction budget.
   const current=this.#context(body),name=current?.name?.replace(/^\[AI\] /,'');
   const line=message.params.data.text.trim();
   const addressed=current?.custody===b.custody&&name
    &&line.slice(0,name.length).toLowerCase()===name.toLowerCase()
    &&/^[,:\s]/.test(line.slice(name.length))
     ?line.slice(name.length).replace(/^[,:\s]+/,''):line;
   if(/^stop[.!]?$/i.test(addressed)){
    this.#feed({kind:this.#mode==='limits'?'owner.stop':'instruction.cancel',body,payload:{player:b.owner}});return;
   }
   this.#feed((this.#mode==='replies'?repliesHeard:ownerInstruction)(message,`${this.#session}:${message.params.seq}`));
  }else if(message.method==='mc.state')this.#feed({kind:'mc.state',body,payload:clone(message.params.data)});
 }
 #feed(event){
  if(this.#closed)return;
  const previous=new Map([...this.#bindings.keys()].map(body=>[body,machine(this.#memory(body))?.job?.id]));
  let out;
  const beforeRuntime=this.#runtime?.checkpoint(),now=Date.now(),candidate=this.#runtime?.fork();
  if(candidate)out=event.kind==='owner.stop'?candidate.stopOwner(event.body,event.payload.player,now):candidate.step(event,now);
  else {out=(this.#mode==='replies'?repliesStep:programStep)(event,this.#memory(event.body));}
  for(const body of this.#bindings.keys()){
    const m=candidate?candidate.memory(body):body===event.body?out.memory:this.#memory(body),j=machine(m)?.job;
    if(this.#mode==='replies'&&j?.id&&j.id!==previous.get(body)&&j.status==='running'){
      const i=out.actions.findIndex(a=>a.body===body&&a.kind==='mc.reply'&&a.payload.text===rules.templates.ack);
      if(i>0)out.actions.unshift(...out.actions.splice(i,1));
    }
    if(this.#mode!=='replies'&&j?.id&&j.id!==previous.get(body)&&j.status==='running')out.actions.unshift({kind:'mc.reply',body,
      correlation_id:this.#mode==='limits'?`${body}:instruction-ack:${j.id}`:`instruction-ack-${randomUUID()}`,payload:{text:m.outcome?.kind==='come'?'I will come to the checked place in your claim.':rules.templates.ack}});
  }
  if(candidate){
   const body=this.#bindings.keys().next().value;
   this.#observe({kind:'limits.input',body,input:event,now},
    {body,runtime:beforeRuntime},{actions:out.actions,memory:{body,runtime:candidate.checkpoint()}});
   if(this.#closed)return;
   this.#runtime=candidate;
  }
  if(!this.#runtime){
   this.#observe(event,this.#memory(event.body),out);
   if(this.#closed)return;
   this.#memories.set(event.body,out.memory);
  }
  if(!out.actions.length)return;
  const turns=new Map(this.#turns);
  const task=(async()=>{for(const a of out.actions){
    const run=()=>this.#effect(a,turns.get(a.body));
    if(a.kind==='mc.reply'){const pending=this.#text.then(run);this.#text=pending.catch(()=>{});await pending;}
    else await run();
  }})().catch(e=>{this.#fault=e;this.close();}).finally(()=>this.#tasks.delete(task));
  this.#tasks.add(task);
 }
 #observe(event,before,out){
  try{if(this.#observeTransition)this.#observeTransition(clone(event),clone(before),clone(out));}
  catch(error){this.#fault=error;this.close();throw error;}
 }
 #retire(body,id){
  if(this.#closed||this.#mode!=='replies'||!Object.hasOwn(this.#memory(body).pending,id))return;
  const before=this.#memory(body),memory=clone(before);delete memory.pending[id];
  this.#observe({kind:'host.retire-text',body,correlation_id:id},before,{actions:[],memory});
  if(!this.#closed)this.#memories.set(body,memory);
 }
 async #effect(original,turn){
  if(this.#closed)return;
  const a=clone(original),b=this.#bindings.get(a.body),c=this.#context(a.body);
  if(!b||c?.custody!==b.custody){this.close();return;}
  const eligible=()=>{
   if(this.#closed||this.#context(a.body)?.custody!==b.custody)return false;
   const m=this.#memory(a.body),core=machine(m);
   if(a.kind==='llm.complete')return m.pending?.correlation_id===a.correlation_id||m.grounding?.pending?.correlation_id===a.correlation_id||m.model?.correlation_id===a.correlation_id||core.model?.correlation_id===a.correlation_id;
   if(a.kind==='mc.stop')return (m.stop??m.grounding?.stop??(core.stop?.action??core.stop)?.correlation_id??core.stop)===a.correlation_id;
   if(m.stop||m.grounding?.stop||core.stop)return false;
   if(a.kind==='mc.reply')return this.#turns.get(a.body)===turn&&(this.#mode!=='replies'||!!m.pending?.[a.correlation_id]);
   return core.inFlight?.action?.correlation_id===a.correlation_id;
  };
  // This private queue owns intentions, not wire receipts. Retire an intention
  // that will never be issued; durable owner-gate uncertainty remains separate.
  const retireText=()=>{
   if(this.#mode==='replies'&&a.kind==='mc.reply')this.#retire(a.body,a.correlation_id);
  };
  if(!eligible()){retireText();return;}
  if(a.kind==='llm.complete'){
   if(this.#models>=8)throw Error('bounded instruction model slots exhausted');
   this.#models++;let timer;
   try{
    const reply=await Promise.race([Promise.resolve().then(()=>this.#port.dispatch(clone(a))),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('recorded/scripted port timeout')),2000);})]);
    if(eligible()&&reply?.kind==='llm.reply'&&reply.correlation_id===a.correlation_id)
     this.#feed({...clone(reply),body:a.body});
   }finally{clearTimeout(timer);this.#models--;}
   return;
  }
  if(a.kind==='mc.reply'){
   const text=semantic(a,this.#memory(a.body),this.#mode);
   if(!text||filterLine(text,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow'){retireText();return;}
   a.payload={text};
  }
  const event=await this.#deliver(a,b.custody,eligible);
  if(event.kind==='mc.result')this.#feed(event);
  else if(event.kind==='host.suppressed')retireText();
 }
 snapshot(body){if(this.#fault)throw this.#fault;return clone(this.#memory(body));}
 metrics(){return this.#runtime?.metrics()??null;}
 async flush(){await Promise.resolve();if(this.#fault)throw this.#fault;await this.#text;}
 close(){this.#closed=true;}
}
export class ProgramMindHost extends InstructionMindHost {
 /** @param {{body: string, context: (body: string) => any, deliver: (...args: any[]) => any, port: {dispatch: (action: any) => any}, claim: any, named_places?: any, allowed_blocks?: string[], capabilities?: string[], observeTransition?: (...args: any[]) => void}} options */
 constructor({body,...options}){super({...options,mode:'program',bindings:[{body,...options}],config:undefined,metricsKey:undefined});}
}
export class OwnerRepliesMindHost extends InstructionMindHost {
 /** @param {{body: string, context: (body: string) => any, deliver: (...args: any[]) => any, port: {dispatch: (action: any) => any}, claim: any, named_places?: any, allowed_blocks?: string[], capabilities?: string[], observeTransition?: (...args: any[]) => void}} options */
 constructor({body,...options}){super({...options,mode:'replies',bindings:[{body,...options}],config:undefined,metricsKey:undefined});}
}
export class LimitsMindHost extends InstructionMindHost {
 constructor(options){super({...options,mode:'limits'});}
}
