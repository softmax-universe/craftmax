// Opt-in pure owner lifecycle. Host authenticates body/session/context and dispatch.
import {initialMemory as coreMemory,step as coreStep} from '../core/index.js';
import {ownerInstruction} from '../instructions/index.js';
import {filterLine} from '../reply-filter/index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
// Length-delimited authenticated epoch namespaces both wrapper and executor IDs.
// Keep core memory IDs private; translate only at the host/event boundary.
const epoch=m=>`bo:${m.body.length}:${m.body}:${m.context.session.length}:${m.context.session}:`;
const coreAction=(a,m)=>({...a,correlation_id:`${epoch(m)}c:${a.correlation_id.slice(m.body.length+1)}`});
const coreEvent=(e,m)=>['mc.result','mc.stuck'].includes(e.kind)
 ? (typeof e.correlation_id==='string'&&e.correlation_id.startsWith(`${epoch(m)}c:`)
   ? {...e,correlation_id:`${m.body}:${e.correlation_id.slice(`${epoch(m)}c:`.length)}`} : null)
 : e;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const point=p=>exact(p,['x','y','z'])&&Object.values(p).every(Number.isSafeInteger);
export const lines={ack:'I will dig the checked basement and haul its dirt.',done:'The basement is dug and its dirt delivered. I am returning to you.',help:'The basement job needs help. I will not retry it.',stop:'I am stopping the job.'};
export const outputSchema={oneOf:[
 {type:'object',additionalProperties:false,required:['type','kind','profile'],properties:{type:{const:'job'},kind:{const:'mine'},profile:{const:'basement'}}},
 {type:'object',additionalProperties:false,required:['type'],properties:{type:{const:'decline'}}}
]};
export function heard(message,id){const e=ownerInstruction(message,id);if(message.params.data.data_class!==undefined)e.payload.data_class=message.params.data.data_class;return e;}
export function initialMemory(body,owner,context,policy){
 if(typeof owner!=='string'||!owner||typeof context?.session!=='string'||!context.session||typeof context?.helper_name!=='string'||!context.helper_name)throw TypeError('trusted owner/session/name required');
 if(typeof body!=='string'||!body||epoch({body,context}).length>104)throw TypeError('body/session epoch exceeds wire ID budget');
 // Use the executor's exact admission checks without dispatching its query.
 const c=coreStep({kind:'basement.context',body,payload:context.basement},coreMemory(body)).memory;
 const out=coreStep({kind:'job.start',body,payload:{id:'validate',kind:'basement',params:context.params}},c);
 if(!out.memory.job||!['mc.goto','mc.follow','mc.reply'].every(k=>context.ops?.includes(k)))throw TypeError('invalid basement context');
 return {version:1,body,owner,context:cp(context),policy:cp(policy),core:c,sequence:0,seen:[],pending:null,started:false,available:true,cancelled:false,status:'idle',motion:null,stop:null,replies:{},banned:[]};
}
// Last-hop queue fence: hosts MUST discard unsent actions that fail this check,
// including old ack/status text. Stop barriers remain dispatchable on revocation.
export function dispatchable(a,m){
 if(a?.body!==m.body||typeof a.correlation_id!=='string'||!a.correlation_id)return false;
 const id=a.correlation_id;
 if(a.kind==='mc.stop')return exact(a.payload,[])&&(id===m.stop||id===(m.core.stop?coreAction(m.core.stop,m).correlation_id:null));
 if(!m.available)return false;
 if(a.kind==='mc.reply')return exact(a.payload,['text'])&&Object.hasOwn(m.replies,id)&&m.replies[id]===a.payload.text&&m.policy?.owner_online===true&&m.policy?.reply_allowed===true;
 if(m.cancelled)return false;
 if(a.kind==='llm.complete')return id===m.pending?.correlation_id&&JSON.stringify(a)===JSON.stringify(m.pending.action);
 if(id===m.motion?.correlation_id)return a.kind===(m.motion.phase==='return'?'mc.goto':'mc.follow')&&JSON.stringify(a.payload)===JSON.stringify(m.motion.phase==='return'?{player:m.owner,r:2}:{player:m.owner,dist:3,seconds:4});
 return [m.core.inFlight,m.core.haul?.inFlight].some(p=>p&&JSON.stringify(a)===JSON.stringify(coreAction(p,m)));
}
export function step(event,memory){
 const m=cp(memory),actions=[];
 const emit=(kind,payload)=>{const a={kind,body:m.body,correlation_id:`${epoch(m)}owner:${++m.sequence}`,payload:cp(payload)};actions.push(a);return a;};
 const say=text=>{
  if(!m.available||m.policy?.owner_online!==true||m.policy?.reply_allowed!==true||Object.keys(m.replies).length>=32)return;
  const checked=filterLine(text,m.policy,m.banned,'template');
  if(checked.text!==text)return; // Never replace a progress assertion with unrelated prose.
  const a=emit('mc.reply',{text});m.replies[a.correlation_id]=text;
 };
 const core=e=>{const input=coreEvent(e,m);if(!input)return;const out=coreStep(input,m.core);m.core=out.memory;actions.push(...out.actions.filter(a=>a.kind!=='mc.reply').map(a=>coreAction(a,m)));};
 const cancel=()=>{
  m.pending=null;m.replies={};m.cancelled=true;m.status='stopped';
  if(m.core.job?.status==='running')core({kind:'job.stop',body:m.body,payload:{}});
  else if(m.motion&&!m.stop)m.stop=emit('mc.stop',{}).correlation_id;
 };
 if(event?.body!==m.body||!m.available)return {actions,memory:m};
 if(['body.gone','body.departed','session.closed','safety.kill'].includes(event.kind)){
  m.pending=null;m.available=false;m.cancelled=true;m.motion=null;m.status='stopped';core({kind:'body.gone',body:m.body});return {actions,memory:m};
 }
 if(event.kind==='owner.context'){
  // Context is a custody epoch, not permission to resume uncertain work.
  if(JSON.stringify(event.payload)!==JSON.stringify(m.context)){cancel();m.available=false;}
  return {actions,memory:m};
 }
 if(event.kind==='reply.context'){
  m.policy=cp(event.payload);
  if(m.policy?.owner_online!==true)cancel();
  return {actions,memory:m};
 }
 // Private host queue retirement is not a receipt: bind both ID and exact text,
 // and never credit work or ban text that was not sent for moderation.
 if(event.kind==='reply.unsent'){
  if(typeof event.correlation_id==='string'&&Object.hasOwn(m.replies,event.correlation_id)
   &&exact(event.payload,['text'])&&event.payload.text===m.replies[event.correlation_id])delete m.replies[event.correlation_id];
  return {actions,memory:m};
 }
 if(event.kind==='mc.result'&&Object.hasOwn(m.replies,event.correlation_id)){
  const text=m.replies[event.correlation_id];delete m.replies[event.correlation_id];
  if(event.payload?.code==='moderation_dropped'&&!m.banned.includes(text))m.banned.push(text);
  return {actions,memory:m};
 }
 if(event.kind==='owner.instruction'){
  const p=event.payload;
  if(p?.player!==m.owner||typeof p.id!=='string'||!p.id||p.id.length>128||m.seen.includes(p.id)||typeof p.line!=='string'||p.line.length>1000)return {actions,memory:m};
  const name=m.context.helper_name.replace(/^\[AI\] /,''),line=p.line.trim();
  // mc.heard already means addressed; recheck the bound name rather than accept
  // arbitrary normalised owner input as a new instruction.
  if(!line.toLowerCase().startsWith(`${name.toLowerCase()},`))return {actions,memory:m};
  const text=line.slice(name.length+1).trim();
  if(['minor','adult'].includes(p.data_class)&&m.policy)m.policy.data_class=p.data_class;
  // Stop bypasses even a full instruction ledger. Never wait for model completion.
  if(/^stop[.!]?$/i.test(text)){cancel();say(lines.stop);return {actions,memory:m};}
  if(m.seen.length>=128)return {actions,memory:m};m.seen.push(p.id);
  if(/^(?:how['’]s it going\??|status\??)$/i.test(text)){
   const j=m.core.job;
   say(j?`Basement blocks cleared: ${j.cleared}/138; dirt delivered: ${m.core.haul?.job?.moved??0}/138.`:'No game job is running.');
  }else if(!m.started&&!m.pending&&!m.cancelled&&m.policy?.owner_online===true){
   const a=emit('llm.complete',{purpose:'basement-owner-grounding',schema:outputSchema,prompt:JSON.stringify({instruction:'Interpret the addressed owner line as the supplied checked basement mining profile, or decline. Never supply coordinates, actions, estimates or completion text.',line:p.line,profile:'basement'})});
   m.pending={correlation_id:a.correlation_id,id:p.id,action:cp(a)};m.status='grounding';
  }
  return {actions,memory:m};
 }
 if(event.kind==='llm.reply'){
  if(!m.pending||event.correlation_id!==m.pending.correlation_id||m.cancelled)return {actions,memory:m};
  const pending=m.pending;m.pending=null;const r=event.payload?.reply;
  if(!exact(r,['type','kind','profile'])||r.type!=='job'||r.kind!=='mine'||r.profile!=='basement'){m.cancelled=true;m.status='declined';return {actions,memory:m};}
  m.started=true;core({kind:'job.start',body:m.body,payload:{id:pending.id,kind:'basement',params:m.context.params}});
  if(m.core.job?.status==='running'){m.status='working';say(lines.ack);}else {m.replies={};m.status='needs-help';m.cancelled=true;say(lines.help);}
  return {actions,memory:m};
 }
 if(event.kind==='mc.state'&&event.payload?.owner?.online===false){if(m.policy)m.policy.owner_online=false;cancel();return {actions,memory:m};}
 if(event.kind==='mc.result'&&m.stop&&event.correlation_id===m.stop){
  if(event.payload?.status==='done'&&event.payload.code==='stopped'){m.stop=null;m.motion=null;}
  return {actions,memory:m};
 }
 if(event.kind==='mc.result'&&m.motion&&event.correlation_id===m.motion.correlation_id){
  if(m.cancelled||m.stop)return {actions,memory:m};
  const r=event.payload,phase=m.motion.phase;
  if(r?.status!=='done'||r.code!==(phase==='return'?'arrived':'deadline_reached')||!point(r.evidence?.pos)){
   cancel();m.status='needs-help';say(lines.help);return {actions,memory:m};
  }
  m.motion=null;
  if(phase==='return'){
   const a=emit('mc.follow',{player:m.owner,dist:3,seconds:4});m.motion={correlation_id:a.correlation_id,phase:'follow'};m.status='following';
  }else m.status='idle-follow';
  return {actions,memory:m};
 }
 if(m.cancelled){if(event.kind==='mc.result')core(event);return {actions,memory:m};}
 const previous=m.core.job?.status;
 if(['mc.result','mc.state','mc.stuck'].includes(event.kind))core(event);
 if(previous==='running'&&m.core.job?.status==='done'){
  m.status='returning';say(lines.done);
  const a=emit('mc.goto',{player:m.owner,r:2});m.motion={correlation_id:a.correlation_id,phase:'return'};
 }else if(previous==='running'&&m.core.job?.status==='needs-help'){
  m.replies={};m.status='needs-help';m.cancelled=true;say(lines.help);
 }
 return {actions,memory:m};
}
