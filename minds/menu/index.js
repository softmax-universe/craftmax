// Pure opt-in owner-menu host seam; no model port or ambient I/O.
import {initialMemory,step} from '../core/index.js';
import {initialSmallJobsMemory,smallJobsStep} from '../core/small-jobs.js';
import {buildPosition,expandBuild} from '../core/build-shapes.js';
import {labels as L} from './labels.js';
const copy=v=>JSON.parse(JSON.stringify(v));
const box=b=>b&&buildPosition(b.min)&&buildPosition(b.max)&&['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
export const requiredActs=Object.freeze({
 build:['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.place','mc.stop','mc.reply'],
 haul:['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.stop','mc.reply'],
 mine:['mc.query','mc.goto','mc.dig','mc.store','mc.stop','mc.reply'],
 follow:['mc.follow','mc.stop','mc.reply'],wait:['mc.stop','mc.reply']
});
// Config is authenticated host input, not wire text. Recreate on session/claim/kit change.
export function initialMenuMemory(body,config) {
 if(!config||!/^p_[A-Za-z0-9_-]+$/.test(config.owner)||!Array.isArray(config.acts)
  ||!config.acts.every(a=>typeof a==='string')||!box(config.claim)
  ||['source','destination'].some(k=>config[k]!==undefined&&(!buildPosition(config[k])||!inside(config[k],config.claim))))
  throw new TypeError('invalid trusted menu context');
 return {body,config:copy(config),sequence:0,lastSeq:-1,page:null,draft:null,available:true,
  engine:'core',core:initialMemory(body),small:initialSmallJobsMemory(body,{owner:config.owner,ops:config.acts,
   deadline_s_max:10,claim:[config.claim]})};
}
export function menuStep(event,memory) {
 const m=copy(memory),actions=[];
 if(event.body!==m.body||!m.available)return {memory:m,actions};
 const c=m.config,has=kind=>requiredActs[kind].every(a=>c.acts.includes(a));
 const controller=()=>m[m.engine],busy=()=>{
  const a=controller();return !!(a.inFlight||a.pending||a.stop||['running','waiting-material','stopping-material'].includes(a.job?.status));
 };
 const run=e=>{
  const out=m.engine==='small'?smallJobsStep(e,m.small):step(e,m.core);m[m.engine]=out.memory;
  for(const action of out.actions) {
   if(action.kind==='llm.complete'&&m.engine==='core'&&m.core.job?.kind==='haul') {
    // Haul's only escalation decision is an empty plan for owner help. Resolve
    // that authored policy locally, never send a request to a model port. The
    // existing reducer clears model custody but retains its physical stop barrier.
    const help=step({kind:'llm.reply',body:m.body,correlation_id:action.correlation_id,
     payload:{reply:{plan:[]}}},m.core);
    m.core=help.memory;actions.push(...help.actions);
   } else actions.push(action);
  }
 };
 const emitMenu=(title,choices)=>{
  if(!c.acts.includes('menu.open'))return;
  const id=`${m.body}:menu:${++m.sequence}`;
  const items=choices.map(([key,label,icon='minecraft:paper'],slot)=>({slot,icon,label,job:`menu.${key}`,params:{page:m.sequence}}));
  m.page={id,items,armed:false};
  actions.push({kind:'menu.open',body:m.body,correlation_id:id,payload:{title,items}});
 };
 const root=()=>{
  m.draft=null;
  const choices=[];
  if(!busy()) {
   if(has('follow'))choices.push(['follow',L.follow,'minecraft:feather']);
   if(has('wait'))choices.push(['wait',L.wait,'minecraft:clock']);
   if(c.source&&c.destination&&['x','y','z'].some(k=>c.source[k]!==c.destination[k])&&has('haul'))choices.push(['haul',L.haul,'minecraft:chest']);
   if(c.source&&has('build'))choices.push(['build',L.build,'minecraft:bricks']);
   if(c.destination&&has('mine'))choices.push(['mine',L.mine,'minecraft:iron_pickaxe']);
  }
  const working={build:L.building,haul:L.hauling,mine:L.mining,follow:L.following,wait:L.waiting}[controller().job?.kind]??L.running;
  const status=busy()?working:!controller().job?L.idle:controller().job.status==='done'?L.done:L.help;
  choices.push(['status',status]);emitMenu(L.title,choices);
 };
 const back=[['back',L.back,'minecraft:arrow']];
 const start=(kind,params)=>{
  if(busy()||!has(kind))return;
  m.page=null;m.draft=null;
  const id=`${m.body}:menu-job:${++m.sequence}`;
  if(['follow','wait'].includes(kind)) {
   m.engine='small';m.small.online=true;m.small.idle=false;
  } else {
   m.engine='core';
   if(kind==='mine') {
    const out=step({kind:'mine.context',body:m.body,payload:{claim:c.claim,pos:c.source??c.destination}},m.core);m.core=out.memory;
   }
  }
  run({kind:'job.start',body:m.body,payload:{id,kind,params}});
 };
 if(event.kind==='body.gone') {m.page=null;m.draft=null;run(event);m.available=false;}
 else if(event.kind==='mc.clicked'||event.kind==='menu.chosen') {
  const p=event.payload;
  if(!p||p.player!==c.owner||!Number.isSafeInteger(event.seq)||event.seq<=m.lastSeq)return {memory:m,actions};
  m.lastSeq=event.seq;
  if(event.kind==='mc.clicked')root();
  else {
   const item=m.page?.armed&&m.page.items.find(i=>i.job===p.job&&JSON.stringify(i.params)===JSON.stringify(p.params));
   if(!item)return {memory:m,actions};
   m.page=null; // consume before dispatch: no replay or guessed future-page choice
   const key=item.job.slice(5);
   if(key==='back'||key==='status')root();
   else if(key==='build'&&has('build')&&!busy()) {
    const ray=p.looking_at;
    if(!ray||!buildPosition({x:ray.x,y:ray.y,z:ray.z})) {root();return {memory:m,actions};}
    const origin={x:ray.x,y:ray.y+1,z:ray.z};
    if(!buildPosition(origin)||!inside(origin,c.claim)){root();return {memory:m,actions};}
    m.draft={origin};emitMenu(L.shape,[...['floor','wall','hut','pillar'].map(s=>[s,L[s]]),...back]);
   } else if(['floor','wall','hut','pillar'].includes(key)&&m.draft) {
    m.draft.shape=key;emitMenu(L.size,[['small',L.small],['medium',L.medium],['large',L.large],...back]);
   } else if(['small','medium','large'].includes(key)&&m.draft?.shape) {
    m.draft.n={small:3,medium:4,large:5}[key];emitMenu(L.material,[['oak',L.oak,'minecraft:oak_planks'],['stone',L.stone,'minecraft:stone'],...back]);
   } else if(['oak','stone'].includes(key)&&m.draft?.n) {
    const {shape,origin,n}=m.draft;
    const size=shape==='pillar'?{height:n}:shape==='floor'?{width:n,depth:n}:shape==='wall'?{width:n,height:n}:{width:n,depth:n,height:n};
    const params={source:c.source,shape,origin,size,block:key==='oak'?'minecraft:oak_planks':'minecraft:stone'};
    try {if(expandBuild(params).every(p=>inside(p,c.claim)))start('build',params);else root();}catch{root();}
   } else if(key==='haul')start('haul',{from:c.source,to:c.destination});
   else if(key==='mine') {
    const b=p.region;
    if(box(b)&&inside(b.min,c.claim)&&inside(b.max,c.claim)&&!inside(c.destination,b))start('mine',{box:b,drops_to:c.destination});
    else root();
   } else if(key==='follow'||key==='wait')start(key,{});
  }
 } else if(event.kind==='mc.result'&&m.page?.id===event.correlation_id) {
  if(event.payload?.status==='done'&&event.payload.code==='menu_opened')m.page.armed=true;
  else {m.page=null;m.draft=null;}
 } else if(!['job.start','mine.context','llm.reply'].includes(event.kind))run(event);
 return {memory:m,actions};
}
