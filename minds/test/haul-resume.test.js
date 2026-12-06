import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step} from '../core/index.js';
const copy=v=>JSON.parse(JSON.stringify(v));
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;};
const from={x:0,y:78,z:0},to={x:6,y:78,z:0};
const context={createdAtMs:100,claimRevision:'owner-world-claim-1',custodyRevision:'distinct-exclusive-chests-1',session:'initial'};
const admission={nowMs:200,maxAgeMs:100,claimRevision:context.claimRevision,custodyRevision:context.custodyRevision,session:'recovery'};
const job={id:'haul',kind:'haul',params:{from,to}};
function rig(params=job.params){
 let memory=initialMemory('allay'),queue=[];
 const world={source:{'minecraft:dirt':130,'minecraft:stone':60},destination:{'minecraft:dirt':5,'minecraft:glass':7},held:null};
 const sent=[],mutations=[];
 const feed=e=>{const input=freeze(copy(memory)),event=freeze(copy(e)),a=step(event,input);assert.deepEqual(a,step(event,input),'deterministic frozen step');memory=a.memory;queue.push(...a.actions);return a;};
 const event=(kind,payload={})=>feed({kind,body:memory.body,payload});
 const receipt=(a,payload)=>feed({kind:'mc.result',body:memory.body,correlation_id:a.correlation_id,payload});
 const slots=o=>Object.entries(o).flatMap(([item,count])=>{const a=[];while(count>0){a.push({slot:a.length,item,count:Math.min(64,count)});count-=Math.min(64,count);}return a;}).map((s,slot)=>({...s,slot}));
 const apply=(a,limit=64)=>{
  let evidence={};const p=a.payload;
  if(a.kind==='mc.query')evidence={what:'inventory',inventory:world.held?[copy(world.held)]:[]};
  if(a.kind==='mc.goto')evidence={pos:{x:p.x,y:p.y,z:p.z}};
  if(a.kind==='mc.view_container')evidence={items:slots(p.x===from.x?world.source:world.destination)};
  if(a.kind==='mc.take'){
   assert.equal(world.held,null);const n=Math.min(p.count,world.source[p.item]??0,limit);assert.ok(n>0);world.source[p.item]-=n;world.held={item:p.item,count:n};evidence={item:p.item,count:n,held:copy(world.held)};mutations.push({kind:a.kind,item:p.item,count:n});
  }
  if(a.kind==='mc.store'){
   assert.equal(world.held.item,p.item);const n=Math.min(p.count,world.held.count,limit);world.destination[p.item]=(world.destination[p.item]??0)+n;world.held.count-=n;if(!world.held.count)world.held=null;evidence={item:p.item,count:n,held:copy(world.held)};mutations.push({kind:a.kind,item:p.item,count:n});
  }
  return {status:'done',code:({'mc.query':'queried','mc.goto':'arrived','mc.view_container':'container_viewed','mc.take':'taken','mc.store':'stored','mc.stop':'stopped','mc.reply':'shown'})[a.kind],evidence};
 };
 const next=(commit=true,limit=64)=>{const a=queue.shift();assert.ok(a);sent.push(copy(a));if(commit)receipt(a,apply(a,limit));return a;};
 const run=(limit=64)=>{for(let i=0;queue.length;i++){assert.ok(i<700);next(true,limit);}return memory;};
 event('haul.context',context);event('job.start',{...job,params});
 return {get m(){return memory;},set m(v){memory=copy(v);},get q(){return queue;},clear(){queue=[];},world,sent,mutations,feed,event,receipt,apply,next,run};
}
function recover(r,p={}){r.clear();r.event('transport.disconnected');r.event('transport.disconnected');r.event('body.appeared',{...admission,...p});assert.deepEqual(r.q.map(a=>a.kind),['mc.stop']);}
function complete(r,expected=190){r.run();assert.equal(r.m.job.status,'done');assert.equal(r.m.job.moved,expected);assert.equal(r.m.job.total,expected);assert.equal(r.world.held,null);assert.equal(r.world.source['minecraft:dirt']+r.world.source['minecraft:stone'],190-expected);assert.equal((r.world.destination['minecraft:dirt']-5)+(r.world.destination['minecraft:stone']??0),expected);assert.equal(r.world.destination['minecraft:glass'],7);assert.equal(new Set(r.sent.map(a=>a.correlation_id)).size,r.sent.length);}
test('observed haul: mixed baseline and preexisting destination never enlarge goals',()=>{const r=rig();complete(r);assert.deepEqual(r.m.job.baseline.goal,{'minecraft:dirt':130,'minecraft:stone':60});});
test('observed haul: filtered count remains fixed across partial take/store',()=>{const r=rig({...job.params,item:'minecraft:dirt',count:70});r.run(17);assert.equal(r.m.job.status,'done');assert.equal(r.m.job.moved,70);assert.equal(r.world.source['minecraft:dirt'],60);assert.equal(r.world.source['minecraft:stone'],60);assert.equal(r.world.destination['minecraft:dirt'],75);});
// Twenty pinned pseudo-random public action boundaries, each with committed and
// uncommitted uncertainty. These are JSON reducer simulations, not process kills.
const baseline=rig();baseline.run();assert.ok(baseline.sent.length>20,'baseline must expose at least twenty interruption boundaries');
let seed=56;const selected=new Set();while(selected.size<20){seed=(Math.imul(seed,1664525)+1013904223)>>>0;selected.add(seed%(baseline.sent.length-1));}const cuts=[...selected];
for(const [i,cut] of cuts.entries())for(const committed of [false,true])test(`observed haul boundary ${i+1}/20 at ${cut}, committed=${committed}`,()=>{
 const r=rig();for(let n=0;n<cut;n++)r.next();const a=r.next(false),saved=copy(r.m);if(committed)r.apply(a);
 r.clear();r.m=saved;r.m={...r.m,sequence:0};recover(r);const stopped=copy(r.m);
 r.receipt(a,{status:'done',code:'taken',evidence:{item:'minecraft:dirt',count:64,held:{item:'minecraft:dirt',count:64}}});assert.deepEqual(r.m,stopped,'old result ignored');
 complete(r);
});
test('observed haul: completed destination goal is observed after lost last store',()=>{const r=rig();while(!(r.q[0]?.kind==='mc.store'&&r.m.job.moved===128))r.next();const a=r.next(false);r.apply(a);recover(r);complete(r);assert.equal(r.mutations.filter(a=>a.kind==='mc.store').reduce((n,a)=>n+a.count,0),190);});
test('observed haul: duplicate disconnect during recovery permits a new barrier',()=>{const r=rig();recover(r);r.event('transport.disconnected');r.event('transport.disconnected');r.clear();r.event('body.appeared',{...admission,session:'again'});assert.deepEqual(r.q.map(a=>a.kind),['mc.stop']);complete(r);});
for(const patch of [{nowMs:201},{nowMs:99},{claimRevision:'changed'},{custodyRevision:'changed'}])test(`observed haul admission rejects ${JSON.stringify(patch)}`,()=>{const r=rig();recover(r,patch);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);assert.equal(r.sent.filter(a=>a.kind==='mc.reply').length,1);});
test('observed haul: invalid admission, duplicate session and failed stop stay fenced',()=>{
 const r=rig();r.clear();r.event('body.appeared',{});r.event('job.start',{...job,id:'steal',kind:'mine'});assert.equal(r.q.length,0);
 r.event('body.appeared',admission);const stop=r.q.shift();r.receipt(stop,{status:'failed',code:'interrupted'});assert.equal(r.q.length,0);
 r.event('body.appeared',admission);r.event('job.start',{...job,id:'steal'});assert.equal(r.q.length,0);r.receipt(stop,{status:'done',code:'stopped'});complete(r);
});
for(const phase of ['before','during'])test(`observed haul: terminal body ${phase} recovery never revives`,()=>{const r=rig();if(phase==='during')recover(r);r.clear();r.event('body.gone');r.event('body.appeared',admission);r.event('haul.context',{...context,session:'new'});r.event('job.start',{...job,id:'new'});assert.equal(r.q.length,0);assert.equal(r.m.available,false);});
test('observed haul: changed source/destination or unrelated hand never gets credited',()=>{
 for(const mutate of [w=>w.source['minecraft:dirt']++,w=>w.destination['minecraft:dirt']++,w=>w.destination['minecraft:glass']--,w=>{w.held={item:'minecraft:glass',count:1};}]){
  const r=rig();while(!r.m.job.baseline)r.next();r.clear();mutate(r.world);recover(r);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
 }
});
test('observed haul: immutable binding/goals survive context, prediction and counters drift',()=>{const r=rig();while(!r.m.job.baseline)r.next();const b=copy(r.m.job.baseline);r.event('haul.context',{...context,createdAtMs:200,session:'rewrite'});assert.deepEqual(r.m.job.binding,context);r.m={...r.m,job:{...r.m.job,moved:999,held:{item:'minecraft:dirt',count:64},remaining:{'minecraft:dirt':999}}};recover(r);complete(r);assert.deepEqual(r.m.job.baseline,b);});
test('observed haul: session cap never evicts, longest body IDs fit wire',()=>{const r=rig();r.m={...r.m,body:'a'.repeat(72),sequence:Number.MAX_SAFE_INTEGER-100,haulSessions:Array.from({length:128},(_,i)=>`s${i}`)};r.clear();r.event('body.appeared',admission);assert.equal(r.q.length,0);assert.equal(r.m.haulSessions.length,128);r.m={...r.m,haulSessions:[]};r.event('body.appeared',{...admission,session:'s'.repeat(32)});assert.ok(r.q[0].correlation_id.length<=128);});
test('observed haul: safety bans and seen job IDs retained',()=>{const r=rig();r.m={...r.m,banned:['retained'],seenJobs:[...r.m.seenJobs,'earlier']};recover(r);complete(r);assert.deepEqual(r.m.banned,['retained']);assert.ok(r.m.seenJobs.includes('earlier'));});
test('observed haul: wrong body and malformed evidence cannot advance or mutate',()=>{const r=rig();const saved=copy(r.m);r.feed({kind:'body.appeared',body:'other',payload:admission});assert.deepEqual(r.m,saved);const a=r.q.shift();r.receipt(a,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[{item:'minecraft:dirt',count:65}]}});r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);});
test('observed haul: a legacy-format semantic ban is enforced after recovery',()=>{const r=rig();while(r.q[0]?.kind!=='mc.take')r.next();const canonical=v=>v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`:JSON.stringify(v);const a=r.q[0];const ban=canonical({kind:a.kind,payload:a.payload});r.m={...r.m,banned:[ban]};recover(r);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);assert.deepEqual(r.m.banned,[ban]);});
test('observed haul: mixed-kind context and jobs cannot steal active or stopped-barrier ownership',()=>{for(const kind of ['build','mine','move-block','haul']){const r=rig();const before=copy(r.m);r.event('job.start',{...job,id:'steal',kind});r.event('mine.context',{claim:{min:from,max:to},pos:from});r.event('build.context',{createdAtMs:100,claimRevision:'other'});assert.deepEqual(r.m,before);}});
test('observed haul: contexts cannot steal a running or material-waiting build',()=>{for(const status of ['running','waiting-material','stopping-material']){const m={...initialMemory('allay'),job:{kind:'build',status}};for(const e of [{kind:'haul.context',payload:context},{kind:'job.start',payload:job}]){const out=step({body:'allay',...e},m);assert.deepEqual(out,{actions:[],memory:m});}}});
test('observed haul: malformed/duplicate container slots and negative destination delta stop',()=>{for(const rows of [[{slot:0,item:'minecraft:dirt',count:64},{slot:0,item:'minecraft:dirt',count:1}],[{slot:54,item:'minecraft:dirt',count:1}],[{slot:0,item:'minecraft:dirt',count:65}]]){const r=rig();while(r.q[0]?.kind!=='mc.view_container')r.next();const a=r.q.shift();r.receipt(a,{status:'done',code:'container_viewed',evidence:{items:rows}});r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);}});
test('observed haul: zero-item goals finish without transfer, occupied admission preserves hand',()=>{const empty=rig({...job.params,item:'minecraft:glass'});empty.run();assert.equal(empty.m.job.status,'done');assert.equal(empty.m.job.total,0);assert.equal(empty.mutations.length,0);const r=rig();r.world.held={item:'minecraft:glass',count:1};r.run();assert.equal(r.m.job.status,'needs-help');assert.deepEqual(r.world.held,{item:'minecraft:glass',count:1});assert.equal(r.mutations.length,0);});
test('observed haul: session invalid one-past maximum and extra admission fields hold',()=>{for(const p of [{...admission,session:'s'.repeat(33)},{...admission,extra:true},{...admission,maxAgeMs:-1},{...admission,nowMs:NaN}]){const r=rig();r.clear();r.event('body.appeared',p);assert.equal(r.m.haulRecovery.phase,'invalid-context');assert.equal(r.q.length,0);}});
for(const status of ['done','needs-help','stopped'])test(`observed haul: reconnect ${status} admits only a fresh job after stop`,()=>{
 const r=rig({...job.params,item:'minecraft:glass'});r.run();r.m={...r.m,job:{...r.m.job,status}};
 r.clear();r.event('transport.disconnected');r.event('transport.disconnected');
 r.event('body.appeared',{});assert.equal(r.q.length,0);assert.equal(r.m.available,false);
 r.event('body.appeared',admission);assert.deepEqual(r.q.map(a=>a.kind),['mc.stop']);
 r.event('haul.context',{...context,session:'too-early'});r.event('job.start',{...job,id:'too-early'});assert.equal(r.q.length,1);
 r.next();assert.equal(r.q.length,0,'old job never restarts');assert.equal(r.m.available,true);
 r.event('body.appeared',admission);assert.equal(r.q.length,0,'used session cannot rearm');
 r.event('job.start',{...job,id:'missing-context'});assert.equal(r.q.length,0,'new route needs fresh custody context');
 r.event('haul.context',{...context,createdAtMs:200,session:'fresh'});
 r.event('job.start',{...job,id:'new-job',params:{...job.params,item:'minecraft:dirt',count:1}});r.run();
 assert.equal(r.m.job.id,'new-job');assert.equal(r.m.job.status,'done');assert.equal(r.m.job.moved,1);assert.equal(r.mutations.length,2);
 assert.ok(r.m.seenJobs.includes('haul'));assert.ok(r.m.seenJobs.includes('new-job'));
});
test('legacy haul remains unchanged without context',()=>{const out=step({kind:'job.start',body:'allay',payload:job},initialMemory('allay'));assert.equal(out.memory.haulObserved,undefined);assert.equal(out.actions[0].correlation_id,'allay:1');});
