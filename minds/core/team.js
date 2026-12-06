// One host/hub owns this entire reducer. Never send coordination via game chat.
import {initialMemory,step} from './index.js';
import {expandBuild,cell,cellKey} from './build-shapes.js';
import {validBuildContext,walkAccess,inClaim} from './build-access.js';
const copy=v=>JSON.parse(JSON.stringify(v));
const token=v=>typeof v==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(v);
export function initialTeamMemory({id,session,owner,params,helpers}) {
 if(![id,session,owner].every(token)||!Array.isArray(helpers)||helpers.length<1||helpers.length>2
  ||new Set(helpers.map(h=>h.body)).size!==helpers.length)throw new TypeError('one owner/session and one or two unique helpers required');
 const placements=expandBuild(params),reserved=placements.map(cell),keys=new Set(reserved.map(cellKey));
 const minY=Math.min(...placements.map(p=>p.y)),maxY=Math.max(...placements.map(p=>p.y));
 // First shared-build profile: a central flight corridor clears walking edges.
 // Taller/wider jobs need a different corridor planner, never unsafe low flights.
 if(maxY-minY>2||Math.max(...placements.map(p=>p.x))-Math.min(...placements.map(p=>p.x))!==4||params.source.y>minY||helpers.some(h=>h.context?.moves==='fly'&&h.context.reach!==4))
  throw new TypeError('shared build requires a five-wide, <=3-high design, low source and four-block flying reach');
 const members=helpers.map(({body,context})=>{
  if(!token(body)||!validBuildContext(context)||!inClaim(params.source,context.claim)
   ||context.reserved.length!==reserved.length||context.reserved.some(p=>!keys.has(cellKey(p))))throw new TypeError('trusted full-design helper context required');
  return {body,context:copy(context),memory:step({kind:'build.context',body,payload:context},initialMemory(body)).memory,region:null};
 });
 if(members.length===2&&new Set(members.map(h=>h.context.moves)).size!==2)
  throw new TypeError('two-body shared profile needs one walker and one flyer');
 // Three disjoint vertical slices. Edges remain independently supported from
 // the floor; the middle has its own front/back walls. No duplicated floor/roof.
 const min=Math.min(...placements.map(p=>p.x)),max=Math.max(...placements.map(p=>p.x));
 if(members.length===2)for(const h of members)if(h.context.moves==='fly')h.memory.teamFlightX=Math.floor((min+max)/2);
 const groups=members.length===1?[placements]:[placements.filter(p=>p.x===min),placements.filter(p=>p.x>min&&p.x<max),placements.filter(p=>p.x===max&&max!==min)];
 const walkers=members.filter(h=>h.context.moves==='walk');
 const regions=groups.filter(g=>g.length).map((cells,i)=>({id:i,cells,status:'unowned',body:null,
  eligible:members.filter(h=>h.context.moves==='fly'?(!walkers.length||cells.every(p=>p.x>min&&p.x<max)):cells.every(p=>walkAccess(p,h.context))).map(h=>h.body)}));
 if(regions.some(r=>!r.eligible.length))throw new TypeError('design has no capable helper for a region');
 return {version:1,id,session,owner,source:copy(params.source),members,regions,status:'ready',allocations:[]};
}
export function teamStep(event,memory) {
 const m=copy(memory),actions=[];
 if(event?.session!==m.session||['done','stopped','needs-help','stop-failed'].includes(m.status))return {actions,memory:m};
 const stop=(reason,gone=null)=>{
  m.status='stopping';m.reason=reason;m.pendingStops=[];
  for(const h of m.members) {
   if(h.body===gone)continue;
   const a={kind:'mc.stop',body:h.body,correlation_id:`${h.body}:${++h.memory.sequence}`,payload:{}};
   m.pendingStops.push({body:h.body,id:a.correlation_id});actions.push(a);
  }
  if(!m.pendingStops.length)m.status=reason==='owner-stop'?'stopped':'needs-help';
 };
 if(m.status==='stopping') {
  const i=m.pendingStops.findIndex(s=>s.body===event.body&&s.id===event.correlation_id);
  if(event.kind==='mc.result'&&i>=0) {
   if(event.payload?.status!=='done'||event.payload.code!=='stopped')m.status='stop-failed';
   else {m.pendingStops.splice(i,1);if(!m.pendingStops.length)m.status=m.reason==='owner-stop'?'stopped':'needs-help';}
  }
  return {actions,memory:m};
 }
 if(event.kind==='team.stop'){stop('owner-stop');return {actions,memory:m};}
 if(event.kind==='body.gone'&&m.members.some(h=>h.body===event.body)){stop('body-gone',event.body);return {actions,memory:m};}
 if(event.kind==='team.tick'&&m.status==='ready')m.status='running';
 else if(['mc.result','mc.state','mc.stuck','job.tick'].includes(event.kind)&&m.status==='running') {
  const h=m.members.find(h=>h.body===event.body);
  if(!h||h.region===null)return {actions,memory:m};
  const out=step(event,h.memory);h.memory=out.memory;actions.push(...out.actions);
  if(h.memory.job?.status==='needs-help') {
   // Replace child replies/stops with the hub's all-member cancellation fence.
   actions.length=0;stop('member-failed');return {actions,memory:m};
  }
  if(h.memory.job?.status==='done') {
   const r=m.regions[h.region];r.status='done';h.region=null;
  }
 } else return {actions,memory:m};
 // Allocate most-constrained workers first, reserving a region BEFORE emitting
 // its first action. No timeout/absence reassigns an owned or uncertain region.
 for(const h of [...m.members].sort((a,b)=>(a.context.moves==='walk'?0:1)-(b.context.moves==='walk'?0:1))) {
  if(h.region!==null)continue;
  const available=m.regions.filter(r=>r.status==='unowned'&&r.eligible.includes(h.body));
  available.sort((a,b)=>a.eligible.length-b.eligible.length||a.id-b.id);
  const r=available[0];if(!r)continue;
  r.status='owned';r.body=h.body;h.region=r.id;m.allocations.push({region:r.id,body:h.body});
  const out=step({kind:'job.start',body:h.body,payload:{id:`${m.id}:${r.id}`,kind:'build',params:{source:m.source,placements:r.cells}}},h.memory);
  h.memory=out.memory;actions.push(...out.actions);
 }
 if(m.regions.every(r=>r.status==='done'))m.status='done';
 return {actions,memory:m};
}
