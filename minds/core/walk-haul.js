// Pure bounded level-ground haul. Context is authenticated host data, not model output.
import {validMineCapabilities,mineWalkAccess} from './mine-access.js';
const copy=v=>JSON.parse(JSON.stringify(v));
const canonical=v=>Array.isArray(v)?`[${v.map(canonical)}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`)}}`:JSON.stringify(v);
const same=(a,b)=>canonical(a)===canonical(b);
const keys=(v,required,optional=[])=>v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const point=p=>keys(p,['x','y','z'])&&Object.values(p).every(Number.isSafeInteger)&&Math.abs(p.x)<=30000000&&Math.abs(p.z)<=30000000&&p.y>=-2048&&p.y<=2044;
const inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
const box=b=>keys(b,['min','max'])&&point(b.min)&&point(b.max)&&['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const item=s=>typeof s==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const stack=s=>keys(s,['item','count'])&&item(s.item)&&positive(s.count)&&s.count<=64;
const inventory=(v,capacity)=>Array.isArray(v)&&v.length<=capacity&&v.every(stack);
const totals=v=>Object.fromEntries([...new Set(v.map(s=>s.item))].sort().map(i=>[i,v.filter(s=>s.item===i).reduce((n,s)=>n+s.count,0)]).filter(([,n])=>n>0));
const cargoCount=j=>j.cargo.reduce((n,s)=>n+s.count,0);
const actionKey=a=>canonical({kind:a.kind,payload:a.payload});
function arrived(p,g) {
 if(!point(p))return false;
 const d=['x','y','z'].reduce((n,k)=>n+Math.max(p[k]-g[k],g[k]-(p[k]+1),0)**2,0);
 return d<g.r**2||(d===g.r**2&&['x','y','z'].every(k=>g[k]<p[k]+1));
}
function reachable(p,t,reach) {
 return ['x','y','z'].reduce((n,k)=>n+Math.max(Math.abs(p[k]-(t[k]+.5)),Math.abs(p[k]+1-(t[k]+.5)))**2,0)<=reach**2;
}
export function walkingHaulStep(event,memory) {
 const m=copy(memory),actions=[];
 const emit=(kind,payload)=>{const a={kind,body:m.body,correlation_id:`${m.body}:${++m.sequence}`,payload:copy(payload)};actions.push(a);m.history.push({action:copy(a)});return a;};
 const help=(reason,ban=true)=>{
  if(!m.job||m.job.helpReported)return;
  m.job.status='needs-help';m.job.helpReported=true;m.job.failure=reason;
  if(ban&&m.inFlight&&!m.banned.includes(actionKey(m.inFlight)))m.banned.push(actionKey(m.inFlight));
  m.stop=emit('mc.stop',{});
  emit('mc.reply',{text:`Haul needs help: delivered ${m.job.moved} / ${m.job.total??'unknown'}. Held items are preserved; please check the route and containers.`});
 };
 const dispatch=(kind,payload)=>{
  if(++m.job.steps>600||m.banned.includes(actionKey({kind,payload}))){help('bounded-action-limit');return;}
  m.inFlight=emit(kind,payload);
 };
 const finish=()=>{m.job.status='done';m.job.phase='done';emit('mc.reply',{text:`Haul complete: delivered ${m.job.moved} / ${m.job.total}.`});};
 const go=end=>{
  const j=m.job;j.end=end;j.phase='approach';
  const goal=mineWalkAccess(j.params[end],m.haulContext,j.pos,[],[],true,[],j.tried);
  if(!goal){help('no-ground-access');return;}
  j.goal=goal;dispatch('mc.goto',{...goal,r:1});
 };
 const room=(j,i)=>64*(m.haulContext.capabilities.inventory_stacks-j.cargo.length)+j.cargo.filter(s=>s.item===i).reduce((n,s)=>n+64-s.count,0);
 const transfer=(kind,i,count)=>{
  const j=m.job;j.phase='transfer';j.transfer={kind,item:i,count,before:totals(j.cargo)};
  dispatch(kind,{...j.params[kind==='mc.take'?'from':'to'],item:i,count});
 };
 const load=()=>{
  const j=m.job,next=j.remaining.find(s=>s.count>0&&room(j,s.item)>0);
  if(next)transfer('mc.take',next.item,Math.min(64,next.count,room(j,next.item)));
  else if(j.cargo.length){j.tried=[];go('to');}
  else if(j.moved===j.total)finish();
  else help('no-load-progress');
 };
 const unload=()=>{
  const j=m.job;
  if(j.cargo.length)transfer('mc.store',j.cargo[0].item,Math.min(64,totals(j.cargo)[j.cargo[0].item]));
  else if(j.moved===j.total)finish();
  else {j.tried=[];go('from');}
 };
 if(event?.body!==m.body)return {actions,memory:m};
 if(event.kind==='haul.context'){
  const p=event.payload;
  if(!m.inFlight&&!m.stop&&!m.model&&(!m.job||['done','stopped','needs-help'].includes(m.job.status))
   &&keys(p,['claim','pos','capabilities'])&&box(p.claim)&&point(p.pos)&&inside(p.pos,p.claim)
   &&validMineCapabilities(p.capabilities)&&p.capabilities.moves==='walk')m.haulContext=copy(p);
 } else if(event.kind==='body.gone'){
  m.available=false;m.inFlight=null;m.stop=null;if(m.job)m.job.status='stopped';
 } else if(event.kind==='job.start'){
  const p=event.payload,c=m.haulContext;
  if(!c||!m.available||m.inFlight||m.stop||m.model||(m.job&&!['done','stopped','needs-help'].includes(m.job.status))
   ||!keys(p,['id','kind','params'])||p.kind!=='haul'||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)
   ||!keys(p.params,['from','to'],['item','count'])||!point(p.params.from)||!point(p.params.to)||same(p.params.from,p.params.to)
   ||!['from','to'].every(k=>inside(p.params[k],c.claim)&&p.params[k].y===c.pos.y&&p.params[k].y+3<=c.claim.max.y)
   ||(Object.hasOwn(p.params,'item')&&!item(p.params.item))||(Object.hasOwn(p.params,'count')&&(!positive(p.params.count)||p.params.count>3456)))return {actions,memory:m};
  m.seenJobs.push(p.id);m.job={id:p.id,kind:'haul',walking:true,params:copy(p.params),pos:copy(c.pos),status:'running',phase:'initial-inventory',cargo:[],remaining:[],total:null,moved:0,steps:0,tried:[]};
  dispatch('mc.query',{what:'inventory'});
 } else if(event.kind==='mc.stuck'&&m.inFlight&&event.correlation_id===m.inFlight.correlation_id&&m.job?.status==='running')help('stuck');
 else if(event.kind==='mc.result'){
  const r=event.payload,j=m.job,a=m.inFlight;
  if(m.stop&&event.correlation_id===m.stop.correlation_id){if(r?.status==='done'&&r.code==='stopped'){m.stop=null;m.inFlight=null;}}
  else if(a&&event.correlation_id===a.correlation_id&&j?.status==='running'&&!m.stop){
   const row=m.history.find(h=>h.action.correlation_id===a.correlation_id);if(row)row.result=copy(r??{});
   const e=r?.evidence,codes={'mc.query':'queried','mc.goto':'arrived','mc.view_container':'container_viewed','mc.take':'taken','mc.store':'stored'};
   if(r?.status!=='done'||r.code!==codes[a.kind])help('failed-receipt');
   else if(a.kind==='mc.query'){
    if(e?.what!=='inventory'||!inventory(e.inventory,m.haulContext.capabilities.inventory_stacks))help('invalid-inventory');
    else if(j.phase==='initial-inventory'){
     j.cargo=copy(e.inventory);
     if(j.cargo.length)help('preexisting-inventory',false);else {m.inFlight=null;go('from');}
    } else {
     const t=j.transfer,expected={...t.before};expected[t.item]=(expected[t.item]??0)+(t.kind==='mc.take'?t.actual:-t.actual);
     if(expected[t.item]===0)delete expected[t.item];
     if(!same(totals(e.inventory),expected))help('inventory-delta-mismatch');
     else {
      j.cargo=copy(e.inventory);m.inFlight=null;
      if(t.kind==='mc.take'){j.remaining.find(s=>s.item===t.item).count-=t.actual;load();}
      else {j.moved+=t.actual;unload();}
     }
    }
   } else if(a.kind==='mc.goto'){
    if(!arrived(e?.pos,a.payload))help('invalid-arrival');
    else {
     j.pos=copy(e.pos);m.inFlight=null;
     if(!reachable(j.pos,j.params[j.end],m.haulContext.capabilities.reach)){j.tried.push(j.goal);go(j.end);}
     else if(j.end==='from'){j.phase='view';dispatch('mc.view_container',j.params.from);}else unload();
    }
   } else if(a.kind==='mc.view_container'){
    if(!Array.isArray(e?.items)||e.items.length>54||new Set(e.items.map(s=>s?.slot)).size!==e.items.length||!e.items.every(s=>keys(s,['slot','item','count'])&&Number.isInteger(s.slot)&&s.slot>=0&&s.slot<54&&stack({item:s.item,count:s.count})))help('invalid-container');
    else {
     if(j.total===null){
      let budget=j.params.count??3456;
      for(const s of [...e.items].sort((a,b)=>a.slot-b.slot))if(budget&&(!j.params.item||s.item===j.params.item)){
       const n=Math.min(budget,s.count),row=j.remaining.find(r=>r.item===s.item);
       if(row)row.count+=n;else j.remaining.push({item:s.item,count:n});budget-=n;
      }
      j.total=j.remaining.reduce((n,s)=>n+s.count,0);
     }
     // A fresh source view never silently changes the admitted job's remaining count.
     if(j.remaining.some(s=>s.count>(totals(e.items)[s.item]??0)))help('source-shortfall');
     else {m.inFlight=null;load();}
    }
   } else if(a.kind==='mc.take'||a.kind==='mc.store'){
    const t=j.transfer;
    if(!positive(e?.count)||e.count>t.count||e.item!==t.item)help('invalid-transfer');
    else {t.actual=e.count;m.inFlight=null;j.phase='reconcile';dispatch('mc.query',{what:'inventory'});}
   }
  }
 }
 return {actions,memory:m};
}
