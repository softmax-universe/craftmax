// Bounded underground dirt mining profile. Host owns claims/session/capabilities.
// Reference terrain planning, never implicit terraform inside mc.goto.
import {validMineCapabilities} from './mine-access.js';
import {mineHazard as hazard,mineDigChanged} from './mine.js';
import {walkingHaulStep} from './walk-haul.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const key=p=>`${p.x},${p.y},${p.z}`;
const point=p=>p&&Object.keys(p).sort().join(',')==='x,y,z'&&Object.values(p).every(Number.isSafeInteger)&&Math.abs(p.x)<=29999980&&Math.abs(p.z)<=29999980&&p.y>=-2028&&p.y<=2028;
const canonical=v=>Array.isArray(v)?`[${v.map(canonical)}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`)}}`:JSON.stringify(v);
const same=(a,b)=>canonical(a)===canonical(b);
const inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
const box=b=>b&&Object.keys(b).sort().join(',')==='max,min'&&point(b.min)&&point(b.max)&&['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const dirt='minecraft:dirt';
const inventory=(v,capacity)=>Array.isArray(v)&&v.length<=capacity&&v.every(s=>s&&Object.keys(s).sort().join(',')==='count,item'&&s.item===dirt&&Number.isSafeInteger(s.count)&&s.count>0&&s.count<=64);
const count=v=>v.reduce((n,s)=>n+s.count,0);
const arrived=(p,g)=>point(p)&&['x','y','z'].reduce((s,k)=>s+Math.max(p[k]-g[k],g[k]-p[k]-1,0)**2,0)<1;

// Fixed five-wide/three-high chamber, four wide two-long treads. Coordinates are
// relative to the surface origin; the caller cannot inject arbitrary action plans.
export function basementPlan(origin) {
 const p=(x,y,z)=>({x:origin.x+x,y:origin.y+y,z:origin.z+z}),plan=[];
 const go=(x,y,z)=>plan.push({go:p(x,y,z)});
 const cut=(xs,ys,zs)=>{const cells=[];for(const y of ys)for(const x of xs)for(const z of zs)cells.push(p(x,y,z));plan.push({cells});};
 go(6,0,0);
 // Open one extra forward column before each descent. A 1.4-wide body cannot
 // occupy either grid centre of a two-cell pocket enclosed at both ends.
 cut([5,6,7],[-1],[-1,0,1]);go(6,-1,0);
 cut([3,4],[-1],[-1,0,1]);go(4,-1,0);cut([3,4,5],[-2],[-1,0,1]);go(4,-2,0);
 cut([1,2],[-1,-2],[-1,0,1]);go(2,-2,0);cut([1,2,3],[-3],[-1,0,1]);go(2,-3,0);
 cut([0],[-1,-2,-3],[-1,0,1]);go(1,-3,0);cut([-1],[-1,-2,-3],[-1,0,1]);
 cut([-1,0,1],[-4],[-1,0,1]);go(0,-4,0);
 // Advance an exposed face, not a globally occluded top layer. First open a
 // three-wide passage, then widen from inside so the ramp walls don't occlude it.
 for(const xs of [[-2],[-3],[-4],[-5]]){
  for(const x of xs)for(const y of [-2,-3,-4])cut([x],[y],[-1,0,1]);
  go(xs[0]+1,-4,0);
  for(const x of (xs[0]===-2?[-1,-2]:xs))for(const y of [-2,-3,-4])cut([x],[y],[-2,2]);
 }
 for(const [x,y,z] of [[-1,-4,0],[0,-4,0],[2,-3,0],[4,-2,0],[6,-1,0],[6,0,3]])go(x,y,z);
 return plan;
}
export function initialBasementMemory(body){
 if(typeof body!=='string'||!body)throw new TypeError('body required');
 return {body,sequence:0,available:true,context:null,job:null,inFlight:null,stop:null,seenJobs:[],haul:null};
}
export function basementStep(event,memory){
 const m=cp(memory),actions=[];
 const emit=(kind,payload)=>{const a={kind,body:m.body,correlation_id:`${m.body}:basement:${++m.sequence}`,payload:cp(payload)};actions.push(a);return a;};
 const stop=reason=>{
  if(!m.job||m.job.status!=='running')return;
  m.job.status='needs-help';m.job.failure=reason;m.stop=emit('mc.stop',{});
 };
 const rememberHazards=scan=>{
  // A positive hazard is knowledge, not a complete-scan absence claim.
  const known=new Map((m.observation?.scan??[]).filter(b=>hazard(b.block)).map(b=>[key(b.pos),b]));
  for(const b of scan)if(hazard(b.block))known.set(key(b.pos),cp(b));
  if(known.size>4096){stop('hazard-knowledge-limit');return false;}
  m.observation={scan:[...known.values()]};return true;
 };
 const send=(kind,payload)=>{
  if(++m.job.actions>700){stop('action-limit');return;}
  m.inFlight=emit(kind,payload);
 };
 const queryInventory=phase=>{m.job.phase=phase;send('mc.query',{what:'inventory'});};
 const scan=()=>{m.job.phase='scan';send('mc.query',{what:'nearest_blocks'});};
 const advance=()=>{
  const j=m.job;
  if(j.cursor===j.plan.length){j.phase='stage-approach';send('mc.goto',{...j.params.staging,x:j.params.staging.x,y:j.params.origin.y,z:j.params.staging.z-2,r:1});return;}
  const next=j.plan[j.cursor];
  if(next.go){j.phase='move';send('mc.goto',{...next.go,r:1});}else scan();
 };
 const store=()=>{
  if(m.job.cargo.length){m.job.transfer=Math.min(64,count(m.job.cargo));m.job.phase='store';send('mc.store',{...m.job.params.staging,item:dirt,count:m.job.transfer});}
  else {
   // The landed haul reducer owns all subsequent inventory/source accounting.
   const c={...m.context,pos:m.job.pos};
   m.haul={version:1,body:m.body,sequence:m.sequence,job:null,inFlight:null,stop:null,model:null,banned:[],seenJobs:[],history:[],available:true};
   m.haul=walkingHaulStep({kind:'haul.context',body:m.body,payload:c},m.haul).memory;
   m.job.phase='haul';
   const out=walkingHaulStep({kind:'job.start',body:m.body,payload:{id:`${m.job.id}:haul`,kind:'haul',params:{from:m.job.params.staging,to:m.job.params.drops_to,item:dirt,count:m.job.cleared}}},m.haul);
   m.haul=out.memory;m.sequence=m.haul.sequence;actions.push(...out.actions);
   if(!out.actions.length)stop('haul-admission');
  }
 };
 if(event?.body!==m.body)return {actions,memory:m};
 if(event.kind==='body.gone'||event.kind==='body.departed'){
  m.available=false;m.inFlight=null;m.stop=null;if(m.job)m.job.status='stopped';return {actions,memory:m};
 }
 if(event.kind==='job.stop'){stop('owner-stop');return {actions,memory:m};}
 if(m.job?.status==='running'&&m.job.phase==='haul'){
  // A requested haul count is otherwise only an upper bound. Mining's confirmed
  // obligation must not shrink to whatever remains in a changed staging chest.
  if(event.kind==='mc.result'&&event.correlation_id===m.haul.inFlight?.correlation_id&&m.haul.inFlight?.kind==='mc.view_container'&&m.haul.job.total===null&&event.payload?.status==='done'&&Array.isArray(event.payload.evidence?.items)){
   const available=event.payload.evidence.items.filter(s=>s?.item===dirt&&Number.isSafeInteger(s.count)&&s.count>0).reduce((n,s)=>n+s.count,0);
   if(available<m.job.cleared){stop('staging-shortfall');return {actions,memory:m};}
  }
  const out=walkingHaulStep(event,m.haul);m.haul=out.memory;m.sequence=m.haul.sequence;
  if(m.haul.job?.status==='done'){
   if(m.haul.job.total!==m.job.cleared||m.haul.job.moved!==m.job.cleared){stop('haul-obligation');return {actions,memory:m};}
   m.job.status='done';
  }else if(m.haul.job?.status==='needs-help'){m.job.status='needs-help';m.job.failure='haul-failed';m.stop=cp(m.haul.stop);m.inFlight=cp(m.haul.inFlight);}
  actions.push(...out.actions);
  return {actions,memory:m};
 }
 if(event.kind==='basement.context'){
  const c=event.payload;
  if(m.available&&!m.inFlight&&!m.stop&&m.job?.status!=='running'&&c&&Object.keys(c).sort().join(',')==='capabilities,claim,pos'&&box(c.claim)&&point(c.pos)&&inside(c.pos,c.claim)&&validMineCapabilities(c.capabilities)&&c.capabilities.moves==='walk'&&c.capabilities.inventory_stacks>=3&&c.capabilities.reach===4)m.context=cp(c);
 }else if(event.kind==='job.start'){
  const p=event.payload,c=m.context;
  if(!m.available||!c||m.inFlight||m.stop||m.job?.status==='running'||p?.kind!=='basement'||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)||!p.params||Object.keys(p.params).sort().join(',')!=='drops_to,origin,staging'||!['origin','staging','drops_to'].every(k=>point(p.params[k])))return {actions,memory:m};
  const plan=basementPlan(p.params.origin),all=plan.flatMap(s=>s.cells??[s.go]);
  if(!all.every(q=>inside(q,c.claim))||!['staging','drops_to'].every(k=>inside(p.params[k],c.claim)&&p.params[k].y===p.params.origin.y&&p.params[k].y+3<=c.claim.max.y)||Math.abs(p.params.staging.x-p.params.drops_to.x)+Math.abs(p.params.staging.z-p.params.drops_to.z)<=1||c.pos.y!==p.params.origin.y)return {actions,memory:m};
  // Keep containers on the surface, outside the roof/ramp and walking corridor.
  if(!['staging','drops_to'].every(k=>p.params[k].z>=p.params.origin.z+5&&p.params[k].z<=p.params.origin.z+6))return {actions,memory:m};
  m.seenJobs.push(p.id);m.job={id:p.id,kind:'basement',status:'running',params:cp(p.params),plan,cursor:0,cleared:0,stored:0,cargo:[],pos:cp(c.pos),actions:0};queryInventory('initial');
 }else if(event.kind==='mc.state'&&m.job?.status==='running'&&point(event.payload?.pos)){
  m.job.pos=cp(event.payload.pos);
  if(Array.isArray(event.payload.scan)&&event.payload.scan.length<=4096&&event.payload.scan.every(b=>point(b?.pos)&&typeof b.block==='string'))rememberHazards(event.payload.scan);
  if(m.inFlight?.kind==='mc.dig'&&m.observation?.scan?.some(b=>hazard(b.block)&&['x','y','z'].reduce((n,k)=>n+(b.pos[k]-m.job.target[k])**2,0)<=1))stop('adjacent-hazard');
 }else if(event.kind==='mc.stuck'&&m.inFlight?.correlation_id===event.correlation_id)stop('stuck');
 else if(event.kind==='mc.result'){
  const r=event.payload,a=m.inFlight,j=m.job;
  if(m.stop?.correlation_id===event.correlation_id){
   if(r?.status==='done'&&r.code==='stopped'){m.stop=null;m.inFlight=null;if(m.haul){m.haul.stop=null;m.haul.inFlight=null;}}
  }else if(a&&a.correlation_id===event.correlation_id&&j?.status==='running'&&!m.stop){
   const codes={'mc.goto':'arrived','mc.query':'queried','mc.dig':'broken','mc.store':'stored'},e=r?.evidence;
   if(r?.status!=='done'||r.code!==codes[a.kind])stop('failed-receipt');
   else if(a.kind==='mc.query'&&a.payload.what==='inventory'){
    if(e?.what!=='inventory'||!inventory(e.inventory,m.context.capabilities.inventory_stacks))stop('invalid-inventory');
    else if(j.phase==='initial'){
     if(e.inventory.length)stop('preexisting-inventory');else {j.cargo=[];m.inFlight=null;advance();}
    }else {
     const expected=count(j.cargo)+(j.phase==='dig-inventory'?1:-j.actual);
     if(count(e.inventory)!==expected)stop('inventory-delta-mismatch');
     else {
      j.cargo=cp(e.inventory);m.inFlight=null;
      if(j.phase==='dig-inventory'){
       j.cleared++;j.plan[j.cursor].cells=j.plan[j.cursor].cells.filter(p=>key(p)!==key(j.target));
       if(!j.plan[j.cursor].cells.length){j.cursor++;advance();}else scan();
      }else {j.stored+=j.actual;store();}
     }
    }
   }else if(a.kind==='mc.query'){
    if(e?.what!=='nearest_blocks'||!Array.isArray(e.blocks)||e.blocks.length>4096||!e.blocks.every(b=>point(b?.pos)&&typeof b.block==='string')||new Set(e.blocks.map(b=>key(b.pos))).size!==e.blocks.length)stop('invalid-scan');
    else if(rememberHazards(e.blocks)){
     const remaining=j.plan[j.cursor].cells;
     // Surface-visible is not centre-actionable: open the nearest face first,
     // rather than reaching through the next still-solid tread in authored order.
     const distance=p=>['x','y','z'].reduce((n,k)=>n+(p[k]+.5-(j.pos[k]+.5))**2,0);
     const candidates=remaining.map(p=>e.blocks.find(b=>key(b.pos)===key(p))).filter(Boolean)
      .sort((a,b)=>distance(a.pos)-distance(b.pos)||a.pos.x-b.pos.x||a.pos.y-b.pos.y||a.pos.z-b.pos.z);
     const target=candidates.find(b=>b.block===dirt);
     if(!target)stop('unknown-or-changed-target');
     else if([...e.blocks,...(m.observation?.scan??[])].some(b=>hazard(b.block)&&['x','y','z'].reduce((n,k)=>n+(b.pos[k]-target.pos[k])**2,0)<=1))stop('adjacent-hazard');
     else if(count(j.cargo)>=64*m.context.capabilities.inventory_stacks)stop('inventory-full');
     else {m.inFlight=null;j.target=cp(target.pos);j.phase='dig';send('mc.dig',{...target.pos,expectedBlock:dirt});}
    }
   }else if(a.kind==='mc.dig'){
    if(!mineDigChanged(e,j.target,dirt))stop('invalid-dig');
    else {m.inFlight=null;queryInventory('dig-inventory');}
   }else if(a.kind==='mc.goto'){
    if(!arrived(e?.pos,a.payload))stop('invalid-arrival');
    else {j.pos=cp(e.pos);m.inFlight=null;
     if(j.phase==='stage-approach')store();else {j.cursor++;advance();}
    }
   }else if(a.kind==='mc.store'){
    if(e?.item!==dirt||!Number.isSafeInteger(e.count)||e.count<=0||e.count>j.transfer)stop('invalid-store');
    else {j.actual=e.count;m.inFlight=null;queryInventory('store-inventory');}
   }
  }
 }
 return {actions,memory:m};
}
