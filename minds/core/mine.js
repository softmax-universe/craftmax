// Pure bounded typed mining. Claims are authenticated host context, never model data.
import {validMineCapabilities,mineWalkAccess} from './mine-access.js';
const copy=v=>JSON.parse(JSON.stringify(v));
const canonical=v=>Array.isArray(v)?`[${v.map(canonical)}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`)}}`:JSON.stringify(v);
const same=(a,b)=>canonical(a)===canonical(b);
const keys=(v,required,optional=[])=>v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const xyz=p=>({x:p.x,y:p.y,z:p.z});
const point=p=>keys(p,['x','y','z'])&&Object.values(p).every(Number.isSafeInteger)&&Math.abs(p.x)<=30000000&&Math.abs(p.z)<=30000000&&p.y>=-2048&&p.y<=2046;
const box=b=>keys(b,['min','max'])&&point(b.min)&&point(b.max)&&['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
const distance=(a,b)=>['x','y','z'].reduce((s,k)=>s+(a[k]-b[k])**2,0);
const id=v=>typeof v==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
const stack=s=>keys(s,['item','count'])&&id(s.item)&&Number.isInteger(s.count)&&s.count>0&&s.count<=64;
const palette=['dirt','stone','cobblestone','grass_block','oak_planks','glass','diamond_block','gold_block','iron_block','emerald_block','deepslate','netherrack'].map(s=>`minecraft:${s}`);
export const mineHazard=b=>b==='minecraft:lava'||b==='minecraft:water'||/:(chest|trapped_chest|ender_chest|crafter|decorated_pot|barrel|.*shulker_box|hopper|furnace|blast_furnace|smoker|dispenser|dropper|brewing_stand)$/.test(b);
const hazard=mineHazard;
export const mineDigChanged=(e,target,block)=>same(e?.changed,[{pos:target,from:block,to:'minecraft:air'}]);
const blocks=(v,query=false)=>Array.isArray(v)&&v.length<=4096&&v.every(b=>keys(b,['pos','block'],query?['state']:[])&&point(b.pos)&&id(b.block)
  &&(!Object.hasOwn(b,'state')||typeof b.state==='string'&&b.state.length>=1&&b.state.length<=512))&&new Set(v.map(b=>canonical(b.pos))).size===v.length;
const actionKey=a=>canonical({kind:a.kind,payload:a.payload});
function arrival(p,g) {
  if(!point(p))return false;
  const ds=['x','y','z'].map(k=>Math.max(p[k]-g[k],g[k]-(p[k]+1),0));
  const squared=ds.reduce((s,d)=>s+d*d,0);
  return squared<g.r**2||(squared===g.r**2&&['x','y','z'].every(k=>g[k]<p[k]+1));
}

export function mineStep(event,memory) {
  const m=copy(memory),actions=[];
  const emit=(kind,payload)=>{const a={kind,body:m.body,correlation_id:`${m.body}:${++m.sequence}`,payload:copy(payload)};actions.push(a);m.history.push({action:copy(a)});return a;};
  const dispatch=(kind,payload)=>{
    if(m.job&&++m.job.steps>600){help('Mining reached its safe action limit. Can you check the remaining box?');return;}
    const a={kind,payload};if(m.banned.includes(actionKey(a))) {help('A previous action failed. Can you help me check the area?');return;}m.inFlight=emit(kind,payload);};
  const help=text=>{if(!m.job||m.job.helpReported)return;m.job.status='needs-help';m.job.helpReported=true;m.stop=emit('mc.stop',{});emit('mc.reply',{text});};
  const failure=()=>{if(m.inFlight&&!m.banned.includes(actionKey(m.inFlight)))m.banned.push(actionKey(m.inFlight));help('Mining stopped with unconfirmed progress. Can you check the area and held items?');};
  const scan=()=>{m.job.phase='scan';dispatch('mc.query',{what:'nearest_blocks'});};
  const walking=()=>m.mineContext.capabilities?.moves==='walk';
  const access=(target,container=false)=>mineWalkAccess(target,m.mineContext,m.job.pos,m.job.terrain??[],palette,container,m.job.remaining,m.job.triedAccess??[]);
  const store=()=>{const j=m.job;if(!j.params.drops_to){help('My hand holds the mined blocks. Where should I store them?');return;}
    const goal=walking()?access(j.params.drops_to,true):{...j.params.drops_to,y:j.params.drops_to.y+1};
    if(!goal){help('I cannot see supported ground beside the drop container. Can you check the route?');return;}
    j.phase='destination';dispatch('mc.goto',{...goal,r:1});};
  const finish=()=>{const j=m.job;if(j.held){j.afterStore='finish';store();return;}j.status='done';emit('mc.reply',{text:`Mining complete: cleared ${j.cleared} / ${j.total} blocks; stored ${j.stored} drops.`});};
  const choose=observed=>{
    const j=m.job;
    j.terrain=copy(observed);
    if(!j.remaining.length){finish();return;}
    const y=Math.max(...j.remaining.map(p=>p.y));
    const candidates=j.remaining.filter(p=>p.y===y).map(p=>observed.find(b=>same(b.pos,p))).filter(Boolean)
      .sort((a,b)=>distance(a.pos,j.pos)-distance(b.pos,j.pos)||a.pos.x-b.pos.x||a.pos.z-b.pos.z);
    if(!candidates.length){
      // A walker cannot inspect an entire top layer from one side of a pillar.
      // Move around observed box solids, never treat a missing cell as air or
      // dig an unobserved target. Each inspection goal is tried at most once.
      if(walking()&&observed.some(b=>b.block!=='minecraft:air'&&inside(b.pos,j.box))){
        const target=j.remaining.filter(p=>p.y===y).sort((a,b)=>distance(a,j.pos)-distance(b,j.pos)||a.x-b.x||a.z-b.z)[0];
        const tried=j.inspectionGoals??=[];
        const goal=mineWalkAccess(target,m.mineContext,j.pos,observed,palette,false,j.remaining,tried);
        if(goal){tried.push(copy(goal));j.approachTarget=null;j.phase='inspect';dispatch('mc.goto',{...goal,r:1});return;}
      }
      help('Some box cells are not visible. Can you expose or confirm them before I dig?');return;
    }
    j.inspectionGoals=[];
    const target=j.approachTarget ? observed.find(b=>same(b.pos,j.approachTarget.pos)) : candidates[0];
    if(!target){help('The selected block is no longer visible. Can you check the box?');return;}
    // Never infer air from a visibility-bounded scan omission.
    if(target.block==='minecraft:air'){j.remaining=j.remaining.filter(p=>!same(p,target.pos));j.approachTarget=null;scan();return;}
    const hazards=[...observed,...(m.observation?.scan??[]).filter(b=>point(b?.pos)&&id(b.block))];
    if(hazards.some(b=>hazard(b.block)&&distance(b.pos,target.pos)<=1)) {help('I see lava, water or a container beside the next block. Can you make this safe before I continue?');return;}
    if(!palette.includes(target.block)){help('This block may contain items or need special handling. Can you check it before I dig?');return;}
    if(j.held&&(j.held.item!==target.block||j.held.count===64)){j.afterStore='resume';store();return;}
    if(walking()&&j.approachTarget){
      const worst=['x','y','z'].reduce((n,k)=>n+Math.max(Math.abs(j.pos[k]-(target.pos[k]+.5)),Math.abs(j.pos[k]+1-(target.pos[k]+.5)))**2,0);
      if(worst>m.mineContext.capabilities.reach**2){
        j.triedAccess??=[];j.triedAccess.push(j.approachGoal);j.approachTarget=null;
      }
    }
    if(!j.approachTarget){
      if(!walking()&&(target.pos.y+3>m.mineContext.claim.max.y||target.pos.y+3>2047)){help('I cannot get a safe overhead view inside your claim. Can you check this box?');return;}
      const goal=walking()?access(target.pos):{...target.pos,y:target.pos.y+3};
      if(!goal){help('I cannot see supported ground beside the next block. Can you expose a safe route?');return;}
      j.approachGoal=copy(goal);j.approachTarget=copy(target);j.phase='approach';dispatch('mc.goto',{...goal,r:1});return;
    }
    j.target=copy(target);j.phase='dig';dispatch('mc.dig',{...target.pos,expectedBlock:target.block});
  };
  if(event?.body!==m.body)return {actions,memory:m};
  if(event.kind==='mine.context') {
    if(!m.inFlight&&!m.stop&&m.job?.status!=='running'&&keys(event.payload,['claim','pos'],['capabilities'])&&box(event.payload.claim)&&point(event.payload.pos)&&inside(event.payload.pos,event.payload.claim)
      &&(!Object.hasOwn(event.payload,'capabilities')||validMineCapabilities(event.payload.capabilities)))m.mineContext=copy(event.payload);
  } else if(event.kind==='mc.state') {
    const p=event.payload;
    if(point(p?.pos)&&blocks(p?.scan)) {
      m.observation={pos:xyz(p.pos),scan:copy(p.scan)};
      if(m.job?.kind==='mine')m.job.pos=xyz(p.pos);
      if(m.job?.status==='running'&&m.inFlight?.kind==='mc.dig'
        &&p.scan.some(b=>hazard(b.block)&&distance(b.pos,m.inFlight.payload)<=1))
        help('I see lava, water or a container beside this dig. Can you make it safe before I continue?');
    }
  } else if(event.kind==='body.gone') {
    m.available=false;m.inFlight=null;m.stop=null;if(m.job)m.job.status='stopped';
  } else if(event.kind==='job.start') {
    const p=event.payload;
    if(!m.available||m.inFlight||m.stop||m.model||m.job?.status==='running'||!m.mineContext
      ||!keys(p,['id','kind','params'])||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)||p.kind!=='mine'
      ||!keys(p.params,['box'],['drops_to'])||!box(p.params.box)||(p.params.drops_to&&!point(p.params.drops_to)))return {actions,memory:m};
    const original=p.params.box,claim=m.mineContext.claim;
    const clipped={min:{},max:{}};for(const k of ['x','y','z']){clipped.min[k]=Math.max(original.min[k],claim.min[k]);clipped.max[k]=Math.min(original.max[k],claim.max[k]);}
    if(!box(clipped)|| (clipped.max.x-clipped.min.x+1)*(clipped.max.y-clipped.min.y+1)*(clipped.max.z-clipped.min.z+1)>96
      ||(p.params.drops_to&&(!inside(p.params.drops_to,claim)||inside(p.params.drops_to,clipped))))return {actions,memory:m};
    const remaining=[];for(let y=clipped.max.y;y>=clipped.min.y;y--)for(let x=clipped.min.x;x<=clipped.max.x;x++)for(let z=clipped.min.z;z<=clipped.max.z;z++)remaining.push({x,y,z});
    m.seenJobs.push(p.id);m.job={id:p.id,kind:'mine',params:copy(p.params),box:clipped,remaining,total:remaining.length,cleared:0,stored:0,steps:0,held:null,status:'running',phase:'inventory',pos:copy(m.mineContext.pos)};
    if(!same(original,clipped))emit('mc.reply',{text:'I clipped the mining box to your claim. I will only dig inside that smaller box.'});
    dispatch('mc.query',{what:'inventory'});
  } else if(event.kind==='mc.stuck'&&m.inFlight&&event.correlation_id===m.inFlight.correlation_id&&m.job?.status==='running')failure();
  else if(event.kind==='mc.result') {
    const r=event.payload,a=m.inFlight,j=m.job;
    if(m.stop&&event.correlation_id===m.stop.correlation_id){if(r?.status==='done'&&r.code==='stopped'){m.stop=null;m.inFlight=null;}}
    else if(a&&event.correlation_id===a.correlation_id&&j?.status==='running'&&!m.stop){
      const entry=m.history.find(h=>h.action.correlation_id===a.correlation_id);if(entry)entry.result={status:r?.status??null,code:r?.code??null};
      const e=r?.evidence;
      const codes={'mc.query':'queried','mc.goto':'arrived','mc.dig':'broken','mc.store':'stored'};
      if(r?.status!=='done'||r.code!==codes[a.kind])failure();
      else if(a.kind==='mc.query'&&a.payload.what==='inventory'){
        if(e?.what!=='inventory'||!Array.isArray(e.inventory)||e.inventory.length>(m.mineContext.capabilities?.inventory_stacks??1)||!e.inventory.every(stack))failure();
        else if(e.inventory.length)help('Your held items are preserved. Can you empty my hand before mining?');
        else {m.inFlight=null;scan();}
      } else if(a.kind==='mc.query'){
        if(e?.what!=='nearest_blocks'||!blocks(e.blocks,true))failure();else {m.inFlight=null;choose(e.blocks);}
      } else if(a.kind==='mc.goto'){
        if(!arrival(e?.pos,a.payload))failure();
        else {m.inFlight=null;j.pos=xyz(e.pos);if(j.phase==='destination'){j.phase='store';dispatch('mc.store',{...j.params.drops_to,...j.held});}else scan();}
      } else if(a.kind==='mc.dig'){
        const expected={item:j.target.block,count:(j.held?.count??0)+1};
        if(!mineDigChanged(e,j.target.pos,j.target.block)||!same(e?.held,expected))failure();
        else {m.inFlight=null;j.held=expected;j.approachTarget=null;j.triedAccess=[];j.cleared++;j.remaining=j.remaining.filter(p=>!same(p,j.target.pos));scan();}
      } else if(a.kind==='mc.store'){
        const n=e?.count,remaining=j.held.count-n;
        if(!Number.isInteger(n)||n<=0||n>a.payload.count||e.item!==j.held.item||!same(e.held,remaining?{item:j.held.item,count:remaining}:null))failure();
        else {m.inFlight=null;j.stored+=n;j.held=copy(e.held);if(j.held)dispatch('mc.store',{...j.params.drops_to,...j.held});else if(j.afterStore==='finish')finish();else if(walking()){j.approachTarget=null;scan();}else {j.phase='return';dispatch('mc.goto',{x:j.target.pos.x,y:j.target.pos.y+1,z:j.target.pos.z,r:1});}}
      }
    }
  }
  return {actions,memory:m};
}
