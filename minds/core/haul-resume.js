// Opt-in observed-state haul reducer. Pure JSON; the host owns exclusive custody.
const copy=v=>JSON.parse(JSON.stringify(v));
const same=(a,b)=>a===null&&b===null||!!a&&!!b&&a.item===b.item&&a.count===b.count;
const keys=(v,required,optional=[])=>v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const item=v=>typeof v==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const stack=s=>keys(s,['item','count'])&&item(s.item)&&positive(s.count)&&s.count<=64;
const point=p=>keys(p,['x','y','z'])&&Object.values(p).every(Number.isSafeInteger)&&Math.abs(p.x)<=30000000&&Math.abs(p.z)<=30000000&&p.y>=-2048&&p.y<=2046;
const token=s=>typeof s==='string'&&s.length>0&&s.length<=128;
const session=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,32}$/.test(s);
const items=v=>Array.isArray(v)&&v.length<=54&&new Set(v.map(s=>s?.slot)).size===v.length&&v.every(s=>keys(s,['slot','item','count'])&&Number.isInteger(s.slot)&&s.slot>=0&&s.slot<54&&stack({item:s.item,count:s.count}));
const totals=slots=>Object.fromEntries([...new Set(slots.map(s=>s.item))].sort().map(i=>[i,slots.filter(s=>s.item===i).reduce((n,s)=>n+s.count,0)]));
const canonical=v=>Array.isArray(v)?`[${v.map(canonical).join(',')}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`:JSON.stringify(v);
const actionKey=a=>canonical({kind:a.kind,payload:a.payload});
const arrived=(p,g)=>{if(!point(p))return false;const d=['x','y','z'].reduce((n,k)=>n+Math.max(p[k]-g[k],g[k]-(p[k]+1),0)**2,0);return d<1||d===1&&['x','y','z'].every(k=>g[k]<p[k]+1);};
const codes={'mc.stop':'stopped','mc.query':'queried','mc.goto':'arrived','mc.view_container':'container_viewed','mc.take':'taken','mc.store':'stored'};

export function observedHaulStep(event,memory) {
 const m=copy(memory),actions=[];
 const emit=(kind,payload)=>{const a={kind,body:m.body,correlation_id:`${m.body}:haul:${m.haulSession}:${++m.sequence}`,payload:copy(payload)};actions.push(a);m.history.push({action:copy(a)});return a;};
 const help=text=>{m.inFlight=null;if(m.job)m.job.status='needs-help';if(!m.job?.helpReported){if(m.job)m.job.helpReported=true;emit('mc.reply',{text});}};
 const fail=(text='Haul stopped with uncertain items. Please check both containers and give a new instruction.',ban=true)=>{
  if(ban&&m.inFlight&&!m.banned.includes(actionKey(m.inFlight)))m.banned.push(actionKey(m.inFlight));
  m.stop=emit('mc.stop',{});help(text);
 };
 const dispatch=(kind,payload,phase)=>{
  if(m.banned.includes(actionKey({kind,payload}))){fail(undefined,false);return;}
  if(++m.job.steps>600){fail('Haul reached its safe action limit. Please check both containers.',false);return;}
  m.job.phase=phase;m.inFlight=emit(kind,payload);
 };
 const go=(end,phase)=>dispatch('mc.goto',{...m.job.params[end],y:m.job.params[end].y+1,r:1},phase);
 const inspect=()=>go('from','inspect-source');
 const plan=()=>{
  const j=m.job,b=j.baseline,s=j.observedSource,d=j.observedDestination,h=j.held;
  if(!b){
   // Baseline and immutable goals are committed before the host dispatches a take.
   if(h){fail(undefined,false);return;}
   let budget=j.params.count??3456;const goal={};
   for(const slot of j.sourceSlots){if(j.params.item&&slot.item!==j.params.item)continue;const n=Math.min(slot.count,budget);if(n)goal[slot.item]=(goal[slot.item]??0)+n;budget-=n;}
   j.baseline={source:copy(s),destination:copy(d),goal};
  }
  const base=j.baseline,all=new Set([...Object.keys(base.source),...Object.keys(base.destination),...Object.keys(s),...Object.keys(d),...(h?[h.item]:[])]);
  const remaining={};let moved=0;
  for(const i of all){
   const delivered=(d[i]??0)-(base.destination[i]??0),held=h?.item===i?h.count:0,goal=base.goal[i]??0;
   if(delivered<0||delivered>goal||held>goal-delivered
    ||(s[i]??0)!==(base.source[i]??0)-delivered-held){fail('Haul recovery found changed or unaccounted items. Please check both containers.',false);return;}
   if(goal-delivered>0)remaining[i]=goal-delivered;
   moved+=delivered;
  }
  j.remaining=remaining;j.moved=moved;j.total=Object.values(base.goal).reduce((n,c)=>n+c,0);
  // This is a current observed delta, never a sum of old and new receipts.
  if(h){go('to','deliver');return;}
  const next=Object.keys(remaining).sort()[0];
  if(!next){j.status='done';j.phase='done';emit('mc.reply',{text:`Haul complete: verified ${j.moved} / ${j.total} items in destination.`});return;}
  j.next={item:next,count:Math.min(64,remaining[next])};go('from','take');
 };
 if(event?.body!==m.body)return {actions,memory:m};
 if(event.kind==='haul.context'){
  const p=event.payload;
  if(!m.inFlight&&!m.stop&&!m.haulRecovery&&!['running','recovering'].includes(m.job?.status)&&m.available
   &&keys(p,['createdAtMs','claimRevision','custodyRevision','session'])&&Number.isSafeInteger(p.createdAtMs)&&p.createdAtMs>=0&&token(p.claimRevision)&&token(p.custodyRevision)&&session(p.session)
   &&!(m.haulSessions??[]).includes(p.session)&&(m.haulSessions??[]).length<128){
   m.haulContext=copy(p);m.haulSession=p.session;m.haulSessions=[...(m.haulSessions??[]),p.session];
  }
  return {actions,memory:m};
 }
 if(['body.gone','transport.disconnected'].includes(event.kind)){
  m.haulResumeEligible=event.kind==='transport.disconnected'&&!m.haulTerminal&&(m.haulResumeEligible||m.haulRecovery?.resume===true||m.job?.status==='running');
  if(event.kind==='body.gone')m.haulTerminal=true;
  m.available=false;m.inFlight=null;m.stop=null;m.model=null;m.haulRecovery=null;if(m.job)m.job.status='stopped';
  return {actions,memory:m};
 }
 if(event.kind==='body.appeared'&&m.job?.kind==='haul'&&!m.haulTerminal){
  const p=event.payload,resume=!!(m.haulResumeEligible||m.haulRecovery?.resume===true||m.job.status==='running');
  if(!keys(p,['session','nowMs','maxAgeMs','claimRevision','custodyRevision'])||!session(p.session)||!Number.isSafeInteger(p.nowMs)||p.nowMs<0||!Number.isSafeInteger(p.maxAgeMs)||p.maxAgeMs<0||!token(p.claimRevision)||!token(p.custodyRevision)){
   m.haulRecovery={phase:'invalid-context',resume};return {actions,memory:m};
  }
  if((m.haulSessions??[]).includes(p.session))return {actions,memory:m};
  if((m.haulSessions??[]).length>=128){m.haulRecovery={phase:'session-limit',resume};return {actions,memory:m};}
  m.haulSessions=[...(m.haulSessions??[]),p.session];m.haulSession=p.session;
  const b=m.job.binding;
  const authorized=b&&p.nowMs>=b.createdAtMs&&p.nowMs-b.createdAtMs<=p.maxAgeMs&&p.claimRevision===b.claimRevision&&p.custodyRevision===b.custodyRevision;
  m.available=true;m.haulResumeEligible=false;m.inFlight=null;m.model=null;m.job.status='recovering';m.haulRecovery={phase:'stop',authorized:!!authorized,resume};if(!resume)m.haulContext=null;m.stop=emit('mc.stop',{});
  return {actions,memory:m};
 }
 if(m.haulRecovery){
  if(m.haulRecovery.phase==='stop'&&event.kind==='mc.result'&&event.correlation_id===m.stop?.correlation_id&&event.payload?.status==='done'&&event.payload.code==='stopped'){
   const {authorized,resume}=m.haulRecovery;m.haulRecovery=null;m.stop=null;
   if(!resume){m.job.status='stopped';return {actions,memory:m};}
   if(!authorized)help('Haul recovery needs confirmation: the job age, claim or exclusive container custody changed. Please give a new instruction.');
   else {const j=m.job;j.status='running';j.held=null;j.observedSource=null;j.observedDestination=null;j.sourceSlots=null;j.remaining={};dispatch('mc.query',{what:'inventory'},'inventory');}
  }
  return {actions,memory:m};
 }
 if(event.kind==='job.start'){
  const p=event.payload;
  if(!m.available||m.haulTerminal||m.inFlight||m.stop||m.model||['running','recovering'].includes(m.job?.status)||!m.haulContext
   ||!keys(p,['id','kind','params'])||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)||p.kind!=='haul'
   ||!keys(p.params,['from','to'],['item','count'])||!point(p.params.from)||!point(p.params.to)
   ||['x','y','z'].every(k=>p.params.from[k]===p.params.to[k])||(Object.hasOwn(p.params,'item')&&!item(p.params.item))||(Object.hasOwn(p.params,'count')&&!positive(p.params.count)))return {actions,memory:m};
  m.seenJobs.push(p.id);m.haulObserved=true;m.job={id:p.id,kind:'haul',params:copy(p.params),binding:copy(m.haulContext),baseline:null,held:null,steps:0,status:'running',moved:0,total:null};
  dispatch('mc.query',{what:'inventory'},'inventory');
 } else if(event.kind==='mc.stuck'&&event.correlation_id===m.inFlight?.correlation_id&&m.job?.status==='running'&&!m.stop)fail();
 else if(event.kind==='mc.result'){
  const r=event.payload;
  if(m.stop&&event.correlation_id===m.stop.correlation_id){if(r?.status==='done'&&r.code==='stopped'){m.stop=null;m.inFlight=null;}return {actions,memory:m};}
  const a=m.inFlight,j=m.job;
  if(!a||event.correlation_id!==a.correlation_id||j?.status!=='running'||m.stop)return {actions,memory:m};
  if(r?.status!=='done'||r.code!==codes[a.kind]){fail();return {actions,memory:m};}
  const e=r.evidence,phase=j.phase;
  if(a.kind==='mc.query'){
   if(e?.what!=='inventory'||!Array.isArray(e.inventory)||e.inventory.length>1||!e.inventory.every(stack)){fail();return {actions,memory:m};}
   j.held=copy(e.inventory[0]??null);m.inFlight=null;
   if(!j.baseline&&j.held)fail('Your held items are preserved. Please empty my hand before admitting this haul.',false);else inspect();
  }else if(a.kind==='mc.goto'){
   if(!arrived(e?.pos,a.payload)){fail();return {actions,memory:m};}m.inFlight=null;
   if(phase==='inspect-source')dispatch('mc.view_container',j.params.from,'source-view');
   else if(phase==='inspect-destination')dispatch('mc.view_container',j.params.to,'destination-view');
   else if(phase==='take')dispatch('mc.take',{...j.params.from,...j.next},'taking');
   else if(phase==='deliver')dispatch('mc.store',{...j.params.to,...j.held},'storing');
  }else if(a.kind==='mc.view_container'){
   if(!items(e?.items)){fail();return {actions,memory:m};}m.inFlight=null;
   if(phase==='source-view'){j.sourceSlots=copy(e.items).sort((a,b)=>a.slot-b.slot);j.observedSource=totals(e.items);go('to','inspect-destination');}
   else {j.observedDestination=totals(e.items);plan();}
  }else if(a.kind==='mc.take'||a.kind==='mc.store'){
   const n=e?.count,before=j.held?.count??0,after=a.kind==='mc.take'?n:before-n;
   if(!positive(n)||n>a.payload.count||e.item!==a.payload.item||after<0||(after===0?e.held!==null:!stack(e.held)||!same(e.held,{item:e.item,count:after}))){fail();return {actions,memory:m};}
   j.held=copy(e.held);m.inFlight=null;
   // Re-read ALL three holdings before the next mutation. No receipt accumulators.
   dispatch('mc.query',{what:'inventory'},'inventory');
  }
 }
 return {actions,memory:m};
}
