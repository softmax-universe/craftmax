// Opt-in owner slow path; the authenticated host retains per-body custody.
// Storage collectives use the same owner host, but retain a separate bounded
// executor so legacy basement/wall recordings and physical custody are unchanged.
export {initialStorageMemory, storageStep, storageDispatchable} from './storage-network.js';
import {initialMemory as coreMemory, step as coreStep, expandBuild, basementPlan} from './index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const token=s=>typeof s==='string'&&s.length>0&&s.length<=48;
const prefix=m=>`ot:${m.session.length}:${m.session}:`;
const canonical=v=>Array.isArray(v)?`[${v.map(canonical)}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`:JSON.stringify(v);
const same=(a,b)=>canonical(a)===canonical(b);
const key=p=>`${p.x},${p.y},${p.z}`;
const inside=(p,c)=>['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
export function initialMemory({session,owner,name,members}) {
 if(!token(session)||typeof owner!=='string'||!owner||owner.length>128||!token(name)||!Array.isArray(members)||members.length<1||members.length>2)throw TypeError('trusted owner/session/roster required');
 if(new Set(members.map(h=>h.body)).size!==members.length||new Set(members.map(h=>h.slot)).size!==members.length)throw TypeError('duplicate roster');
 const prepared=members.map(h=>{
  if(!token(h.body)||h.owner!==owner||!['dig','wall'].includes(h.slot)||h.kind!==(h.slot==='dig'?'basement':'build'))throw TypeError('owner/program binding');
  const moves=h.slot==='dig'?h.context?.capabilities?.moves:h.context?.moves;
  if(moves!==(h.slot==='dig'?'walk':'fly'))throw TypeError('ineligible capability');
  if(!Array.isArray(h.ops)||!['mc.stop','mc.query','mc.goto','mc.take','mc.store','mc.view_container',h.slot==='dig'?'mc.dig':'mc.place'].every(op=>h.ops.includes(op)))throw TypeError('missing capability');
  let core=coreStep({kind:h.slot==='dig'?'basement.context':'build.context',body:h.body,payload:h.context},coreMemory(h.body)).memory;
  const admitted=coreStep({kind:'job.start',body:h.body,payload:{id:'admission',kind:h.kind,params:h.params}},core);
  if(admitted.memory.job?.status!=='running')throw TypeError('invalid checked program');
  if(h.slot==='wall') {
   const cells=expandBuild(h.params);
   if(cells.some(p=>!inside(p,h.context.claim))||!inside(h.params.source,h.context.claim))throw TypeError('wall outside claim');
  }
  return {...cp(h),core,pending:null};
 });
 if(prepared.length===2) {
  const d=prepared.find(h=>h.slot==='dig'),w=prepared.find(h=>h.slot==='wall');
  const o=d.params.origin,wall=expandBuild(w.params);
  // Bounded composition: the surface wall above the chamber never occupies the
  // eastern access ramp, surface haul lane, or a cell excavated by the walker.
  if(wall.some(p=>p.y<o.y||p.y>o.y+6||p.x<o.x-5||p.x>o.x-1||p.z<o.z-2||p.z>o.z+2)
    ||w.params.source.z<o.z+5||[d.params.staging,d.params.drops_to].some(p=>key(p)===key(w.params.source)))throw TypeError('wall/corridor overlap');
  const cuts=new Set(basementPlan(o).flatMap(s=>s.cells??[]).map(key));
  if(wall.some(p=>cuts.has(key(p))))throw TypeError('overlapping programs');
 }
 return {version:1,session,owner,name,members:prepared,sequence:0,status:'idle',pending:null,stops:[],used:false};
}
export function dispatchable(action,m) {
 if(!action||typeof action.correlation_id!=='string')return false;
 if(action.kind==='mc.stop')return m.stops.some(s=>same(s,action));
 if(!['grounding','working'].includes(m.status))return false;
 return same(action,m.pending)||m.members.some(h=>same(h.pending,action));
}
export function step(event,memory) {
 const m=cp(memory),actions=[];
 const emit=(kind,body,payload)=>{const a={kind,body,correlation_id:`${prefix(m)}${++m.sequence}`,payload:cp(payload)};actions.push(a);return a;};
 const stop=reason=>{
  if(['stopped','stop-failed','done','declined'].includes(m.status))return;
  const working=m.status==='working';m.status='stopped';m.reason=reason;m.pending=null;
  for(const h of m.members){h.pending=null;if(working)m.stops.push(emit('mc.stop',h.body,{}));}
 };
 const forward=(h,e)=>{
  const out=coreStep(e,h.core);h.core=out.memory;
  // Text is intentionally absent: production text hosts must use the reply gate.
  const ordinary=out.actions.filter(a=>a.kind!=='mc.reply');
  if(ordinary.length>1||ordinary.some(a=>!h.ops.includes(a.kind)||a.kind==='mc.stop'||a.kind==='llm.complete')||['needs-help','waiting-material','stopping-material'].includes(h.core.job?.status)) {stop('member-failed');return;}
  if(ordinary.length){const a=ordinary[0];h.internal=a.correlation_id;h.pending=emit(a.kind,h.body,a.payload);}
 };
 if(event?.session!==m.session)return {actions,memory:m};
 if(event.kind==='mc.result') {
  const barrier=m.stops.find(s=>s.body===event.body&&s.correlation_id===event.correlation_id);
  if(barrier){if(event.payload?.status==='done'&&event.payload.code==='stopped')m.stops=m.stops.filter(s=>s!==barrier);else m.status='stop-failed';return {actions,memory:m};}
 }
 if(['session.closed','owner.offline','owner.context'].includes(event.kind)) {stop(event.kind);return {actions,memory:m};}
 const h=m.members.find(h=>h.body===event.body);
 if(!h)return {actions,memory:m};
 if(['body.gone','body.departed','safety.kill'].includes(event.kind)||event.kind==='mc.state'&&event.payload?.owner?.online===false){stop('body-unavailable');return {actions,memory:m};}
 if(event.kind==='owner.instruction') {
  const p=event.payload;
  if(p?.player!==m.owner||typeof p.line!=='string'||p.line.length>1000||!p.line.toLowerCase().startsWith(`${m.name.toLowerCase()},`))return {actions,memory:m};
  const text=p.line.slice(m.name.length+1).trim().toLowerCase();
  if(['stop','stop.','stop!'].includes(text)){stop('owner-stop');return {actions,memory:m};}
  if(m.used||m.status!=='idle')return {actions,memory:m};
  m.used=true;m.status='grounding';
  // Model chooses only the whole prechecked roster or decline, never coordinates,
  // body IDs, new skills, prose or a partial assignment. Same contract for one body.
  const assignments=m.members.map(h=>({slot:h.slot,program:h.kind}));
  const schema={oneOf:[{type:'object',additionalProperties:false,required:['assignments'],properties:{assignments:{const:assignments}}},{type:'object',additionalProperties:false,required:['decline'],properties:{decline:{const:true}}}]};
  m.pending=emit('llm.complete',h.body,{purpose:'owner-team',schema,prompt:JSON.stringify({instruction:'Assign the checked programs for this owner instruction, or decline. No world or action parameters may be supplied.',line:p.line,roster:m.members.map(h=>({slot:h.slot,moves:h.slot==='dig'?h.context.capabilities.moves:h.context.moves,program:`programs/${h.slot}.json (idle)`,kind:h.kind}))})});
 }else if(event.kind==='llm.reply'&&m.status==='grounding'&&m.pending?.body===event.body&&m.pending.correlation_id===event.correlation_id) {
  m.pending=null;
  const r=event.payload?.reply,assignments=m.members.map(h=>({slot:h.slot,program:h.kind}));
  if(!exact(r,['assignments'])||!same(r.assignments,assignments)){m.status='declined';return {actions,memory:m};}
  m.status='working';
  for(const member of m.members){if(m.status!=='working')break;forward(member,{kind:'job.start',body:member.body,payload:{id:`${prefix(m)}job`,kind:member.kind,params:member.params}});}
 }else if(m.status==='working'&&event.kind==='mc.result'&&h.pending?.correlation_id===event.correlation_id) {
  h.pending=null;forward(h,{...event,correlation_id:h.internal});
  if(m.status==='working'&&m.members.every(h=>h.core.job?.status==='done'))m.status='done';
 }else if(m.status==='working'&&event.kind==='mc.stuck'&&h.pending?.correlation_id===event.correlation_id)forward(h,{...event,correlation_id:h.internal});
 else if(m.status==='working'&&event.kind==='mc.state')forward(h,event);
 return {actions:actions.filter(a=>dispatchable(a,m)),memory:m};
}
