// Pure opt-in two-endpoint hub custody around the recorded owner reducer.
// Endpoint sessions and the run ID are authenticated host input, never game text.
import {initialMemory as ownerMemory,step as ownerStep,dispatchable as ownerDispatchable} from '../basement-owner/index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
// JSON object field order is not wire semantics (independent JVM Maps vary).
// Preserve every key/value and array/slot order; do not normalize away extras.
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const same=(a,b)=>canonical(a)===canonical(b);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=s=>typeof s==='string'&&s.length>0&&s.length<=64;
export function initialMemory(body,owner,context,policy,{run,source,endpoints}){
 if(!id(run)||!exact(endpoints,Object.keys(endpoints??{}))||Object.keys(endpoints).length!==2||!Object.hasOwn(endpoints,source)||!Object.entries(endpoints).every(([server,session])=>id(server)&&id(session)))throw TypeError('two authenticated endpoint sessions and a unique run required');
 return {version:1,run,body,owner,endpoints:cp(endpoints),server:source,generation:0,sequence:0,phase:'active',inner:ownerMemory(body,owner,context,policy),pending:{},transit:null,failure:null,observed:{}};
}
// Actions carry hub routing bindings; never route a stored effect by a mutable
// body-only route table. Recheck this immediately before the actual endpoint send.
export function dispatchable(effect,m){
 const p=m.pending[effect?.action?.correlation_id];
 return !!p&&!p.sent&&same(effect,p.effect)&&(p.barrier||m.phase==='reconciling'&&p.probe||m.phase==='active'&&ownerDispatchable(p.inner,m.inner));
}
export function step(input,memory){
 const m=cp(memory),actions=[];
 const put=(inner,server=m.server,{probe=false,barrier=false}={})=>{
  if(m.phase==='failed'&&!barrier)return;
  if(Object.keys(m.pending).length>=64){fail('pending-effect-limit');return;}
  const action={...cp(inner),correlation_id:`bm:${m.run.length}:${m.run}:${m.generation}:${++m.sequence}`};
  const effect={server,session:m.endpoints[server],action};
  m.pending[action.correlation_id]={effect:cp(effect),inner:cp(inner),sent:false,probe,barrier};actions.push(effect);return effect;
 };
 const ingest=e=>{const out=ownerStep(e,m.inner);m.inner=out.memory;for(const a of out.actions)put(a);};
 const fail=reason=>{
  if(m.phase==='failed')return;
  retireReplies();m.phase='failed';m.failure=reason;m.pending={};actions.splice(0);m.inner.available=false;m.inner.cancelled=true;m.inner.pending=null;m.inner.replies={};
  // Cancellation barriers target BOTH pinned endpoints; neither may resume work.
  // Keep failed barriers retained/dispatchable, never retry them automatically.
  for(const server of Object.keys(m.endpoints))put({kind:'mc.stop',body:m.body,payload:{}},server,{barrier:true});
 };
 const retireReplies=()=>{
  for(const [key,p] of Object.entries(m.pending))if(p.inner.kind==='mc.reply'){
   // Sent but unreceipted text is uncertain, not permission to repeat.
   if(p.sent&&!m.inner.banned.includes(p.inner.payload.text))m.inner.banned.push(p.inner.payload.text);
   delete m.pending[key];
  }
  m.inner.replies={};
 };
 const eligible=()=>{
  const j=m.inner.core.job;
  if(j?.status!=='running'||j.phase!=='move'||m.inner.core.stop||m.inner.cancelled)return null;
  return Object.values(m.pending).find(p=>p.sent&&p.inner.kind==='mc.goto'&&p.effect.server===m.server&&ownerDispatchable(p.inner,m.inner));
 };
 const begin=()=>{
  if(m.transit)return true;
  const p=eligible();if(!p){fail('departure-outside-reconciled-movement');return false;}
  retireReplies();
  m.transit={source:m.server,destination:Object.keys(m.endpoints).find(s=>s!==m.server),effect:cp(p.effect),inner:cp(p.inner),cargo:cp(m.inner.core.job.cargo),crossed:false,departed:false,arrived:false,ready:false,ownerOnline:false};
  m.phase='transit';return true;
 };
 const reconcile=()=>{
  const t=m.transit;
  if(m.phase!=='transit'||!t.crossed||!t.departed||!t.arrived||!t.ready)return;
  if(++m.generation>8){fail('crossing-limit');return;}
  m.server=t.destination;m.pending={};m.inner.replies={};m.phase='reconciling';
  put({kind:'mc.query',body:m.body,payload:{what:'inventory'}},m.server,{probe:true});
 };
 const e=input?.event,server=input?.server;
 if(!e||e.body!==m.body||!Object.hasOwn(m.endpoints,server)||input.session!==m.endpoints[server])return {actions,memory:m};
 if(['body.departed','body.arrived','body.gone','mc.state','mc.stuck','owner.instruction'].includes(e.kind)){
  // Fence delayed notifications from a prior visit to this same endpoint, not
  // merely duplicate lifecycle events. Model/action replies use retained IDs.
  if(!Number.isSafeInteger(input.seq)||input.seq<1||input.seq<=(m.observed[server]??0))return {actions,memory:m};
  m.observed[server]=input.seq;
 }
 if(e.kind==='effect.sent'){
  const p=m.pending[e.payload?.action?.correlation_id];
  if(p&&dispatchable(e.payload,m)&&server===p.effect.server){p.sent=true;}
  return {actions,memory:m};
 }
 if(e.kind==='reply.unsent'){
  // Private queue cancellation uses the OUTER routed identity. Never forward
  // arbitrary inner IDs, retire sent uncertainty or manufacture a receipt.
  const key=e.correlation_id,p=typeof key==='string'&&Object.hasOwn(m.pending,key)?m.pending[key]:null;
  if(m.phase==='active'&&server===m.server&&p&&!p.sent&&p.effect.server===server
   &&p.inner.kind==='mc.reply'&&exact(e.payload,['text'])&&e.payload.text===p.inner.payload.text){
   const out=ownerStep({...e,correlation_id:p.inner.correlation_id},m.inner);
   m.inner=out.memory;delete m.pending[key];
  }
  return {actions,memory:m};
 }
 if(m.phase==='failed'){
  const p=m.pending[e.correlation_id];
  if(e.kind==='mc.result'&&p?.sent&&p.barrier&&server===p.effect.server&&e.payload?.status==='done'&&e.payload.code==='stopped')delete m.pending[e.correlation_id];
  return {actions,memory:m};
 }
 if(['safety.kill','session.closed','body.gone'].includes(e.kind)){
  if(server===m.server||server===m.transit?.destination)fail(e.kind);
  return {actions,memory:m};
 }
 if(m.phase!=='active'&&['owner.context','reply.context'].includes(e.kind)){
  const expected=e.kind==='owner.context'?m.inner.context:m.inner.policy;
  if(!same(e.payload,expected))fail('custody-or-policy-revoked');
  return {actions,memory:m};
 }
 if(m.phase!=='active'&&e.kind==='mc.state'&&typeof e.payload?.owner?.online==='boolean'){
  // Initial destination absence pauses ordinary owner proxy migration. Require
  // later positive state plus fresh host readiness; never continue away work.
  if(server===m.transit?.destination){
   if(!e.payload.owner.online&&(m.phase==='reconciling'||m.transit.ready))fail('destination-owner-left');
   else {m.transit.ownerOnline=e.payload.owner.online;if(!e.payload.owner.online)m.transit.ready=false;}
  }
  return {actions,memory:m};
 }
 if(m.phase!=='active'&&e.kind==='mc.stuck'){
  if(server===m.transit?.source&&e.correlation_id===m.transit.effect.action.correlation_id)fail('crossing-stuck');
  return {actions,memory:m};
 }
 // Any authenticated exact owner stop remains model-free during a handoff.
 if(m.phase!=='active'&&e.kind==='owner.instruction'){
  const out=ownerStep(e,m.inner);
  if(out.memory.cancelled&&!m.inner.cancelled)fail('owner-stop-during-crossing');
  return {actions,memory:m};
 }
 if(e.kind==='body.departed'||e.kind==='body.arrived'){
  if(!m.transit&&server!==m.server&&e.kind!=='body.arrived')return {actions,memory:m};
  if(!m.transit&&e.kind==='body.arrived'&&server===m.server)return {actions,memory:m};
  if(!begin())return {actions,memory:m};
  const t=m.transit;
  if(e.kind==='body.departed'&&server===t.source&&e.payload?.server===t.destination)t.departed=true;
  else if(e.kind==='body.arrived'&&server===t.destination&&e.payload?.server===t.destination)t.arrived=true;
  else {fail('conflicting-custody-event');return {actions,memory:m};}
  reconcile();return {actions,memory:m};
 }
 if(e.kind==='mesh.ready'){
  const t=m.transit;
  if(m.phase==='transit'&&t.arrived&&server===t.destination){
   // Host validates destination identity/capabilities/claim/profile from hello,
   // appeared and trusted configuration before supplying this exact binding.
   if(!exact(e.payload,['context','policy'])||!same(e.payload.context,m.inner.context)||!same(e.payload.policy,m.inner.policy)||e.payload.policy.owner_online!==true||!t.ownerOnline){fail('destination-context-mismatch');}
   else {t.ready=true;reconcile();}
  }
  return {actions,memory:m};
 }
 if(e.kind==='mc.result'){
  const p=m.pending[e.correlation_id];
  if(!p?.sent||server!==p.effect.server)return {actions,memory:m};
  if(m.transit&&e.correlation_id===m.transit.effect.action.correlation_id){
   if(e.payload?.status!=='cancelled'||e.payload.code!=='crossing'){fail('uncertain-crossing-result');return {actions,memory:m};}
   m.transit.crossed=true;reconcile();return {actions,memory:m};
  }
  if(m.phase==='active'&&e.payload?.status==='cancelled'&&e.payload.code==='crossing'){
   if(p!==eligible()){fail('crossing-terminal-not-movement');return {actions,memory:m};}
   if(!begin())return {actions,memory:m};
   m.transit.crossed=true;reconcile();return {actions,memory:m};
  }
  if(m.phase==='reconciling'&&p.probe){
   if(e.payload?.status!=='done'||e.payload.code!=='queried'||!same(e.payload.evidence?.inventory,m.transit.cargo)||e.payload.evidence?.what!=='inventory'){fail('destination-inventory-mismatch');return {actions,memory:m};}
   delete m.pending[e.correlation_id];const next=cp(m.transit.inner);m.transit=null;m.phase='active';put(next);
   return {actions,memory:m};
  }
  if(m.phase!=='active'||server!==m.server)return {actions,memory:m};
  delete m.pending[e.correlation_id];ingest({...e,correlation_id:p.inner.correlation_id});
 }else if(m.phase==='active'&&server===m.server){
  // Model replies also require proof of dispatch and this exact routed ID.
  if(e.kind==='llm.reply'){
   const p=m.pending[e.correlation_id];if(!p?.sent||p.inner.kind!=='llm.complete')return {actions,memory:m};
   delete m.pending[e.correlation_id];ingest({...e,correlation_id:p.inner.correlation_id});
  }else if(e.kind==='mc.stuck'){
   const p=m.pending[e.correlation_id];if(p?.sent)ingest({...e,correlation_id:p.inner.correlation_id});
  }else ingest(e);
 }
 // Retire explicitly revoked identities; uncertain sent text stays banned.
 for(const [key,p] of Object.entries(m.pending))if(!p.probe&&!p.barrier&&!ownerDispatchable(p.inner,m.inner)){
  if(p.sent&&p.inner.kind==='mc.reply'&&!m.inner.banned.includes(p.inner.payload.text))m.inner.banned.push(p.inner.payload.text);
  delete m.pending[key];
 }
 return {actions,memory:m};
}
