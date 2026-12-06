import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step} from '../core/index.js';
import {readFileSync} from 'node:fs';
const clone=v=>JSON.parse(JSON.stringify(v));
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
const body='pip',block='minecraft:oak_planks',source={x:-6,y:78,z:0};
const params={source,shape:'floor',origin:{x:0,y:78,z:0},size:{width:4,depth:3},block};
const key=p=>`${p.x},${p.y},${p.z}`;
const context={createdAtMs:100,claimRevision:'claim-v1'};
const admission={session:'fresh',nowMs:200,maxAgeMs:1000,claimRevision:'claim-v1'};
function rig({binding=true}={}) {
 let memory=initialMemory(body),queue=[],hand=null,stock=20,calls=0;
 const world=new Map(),places=[],ids=new Set(),replies=[];
 const feed=e=>{
  const frozen=freeze(clone(memory)),input=freeze(clone(e));
  const out=step(input,frozen);assert.deepEqual(out,step(clone(e),clone(memory)));
  memory=out.memory;queue.push(...out.actions);return out;
 };
 const event=(kind,payload)=>feed({kind,body,payload});
 const apply=a=>{
  assert.ok(++calls<3000);assert.ok(!ids.has(a.correlation_id),'never reuse an emitted ID');ids.add(a.correlation_id);
  let code,evidence={};
  if(a.kind==='mc.reply'){replies.push(a.payload.text);return {status:'done',code:'shown',evidence};}
  if(a.kind==='mc.stop')code='stopped';
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
  else if(a.kind==='mc.query'){
   code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:hand?[clone(hand)]:[]}:
    {what:'nearest_blocks',blocks:[...Array.from({length:12},(_,i)=>({pos:{x:i%4,y:77,z:Math.floor(i/4)},block:'minecraft:stone'})),...Array.from(world,([k,block])=>{const[x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};})]};
  } else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:stock?[{slot:0,item:block,count:stock}]:[]};}
  else if(a.kind==='mc.take'){
   assert.equal(hand,null);assert.ok(a.payload.count<=stock);stock-=a.payload.count;hand={item:block,count:a.payload.count};
   code='taken';evidence={item:block,count:a.payload.count,held:clone(hand)};
  } else if(a.kind==='mc.store'){
   assert.deepEqual(a.payload,{...source,...hand});stock+=hand.count;code='stored';evidence={item:block,count:hand.count,held:null};hand=null;
  } else if(a.kind==='mc.place'){
   assert.ok(!world.has(key(a.payload)),'never duplicate a physical placement');assert.equal(hand?.item,block);assert.ok(hand.count>0);
   world.set(key(a.payload),block);places.push(key(a.payload));hand.count--;if(!hand.count)hand=null;
   code='placed';evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:block}],held:clone(hand)};
  } else assert.fail(a.kind);
  assert.equal(stock+(hand?.item===block?hand.count:0)+world.size,20,'conservation at every physical action');
  return {status:'done',code,evidence};
 };
 const receipt=(a,payload)=>feed({kind:'mc.result',body,correlation_id:a.correlation_id,payload});
 const next=()=>{const a=queue.shift();assert.ok(a);receipt(a,apply(a));return a;};
 const pump=()=>{while(queue.length)next();};
 const resume=(p=admission)=>{queue=[];memory=clone(memory);event('body.appeared',p);};
 if(binding)event('build.context',context);
 event('job.start',{id:'build',kind:'build',params});
 return {feed,event,apply,receipt,next,pump,resume,world,places,replies,
  get memory(){return memory;},get queue(){return queue;},get hand(){return hand;},get stock(){return stock;},
  restore:m=>{memory=clone(m);},setHand:h=>{hand=h;},removeCell:k=>{world.delete(k);stock++;}};
}
const baseline=rig();let steps=0;while(baseline.queue.length){baseline.next();steps++;}
assert.equal(baseline.memory.job.status,'done');
// A pinned LCG produces twenty distinct action boundaries, independent of results.
const points=new Set();let seed=56;while(points.size<20){seed=(Math.imul(seed,1664525)+1013904223)>>>0;points.add(seed%(steps-1));}
for(const point of [...points].sort((a,b)=>a-b))for(const committed of [false,true])test(`build re-observes boundary ${point}, uncertain action committed=${committed}`,()=>{
 const r=rig();for(let i=0;i<point;i++)r.next();
 const uncertain=r.queue.shift(),saved=clone(r.memory);
 const late=committed?r.apply(uncertain):null;
 r.restore(saved);r.event('transport.disconnected',{});r.resume();
 assert.deepEqual(r.queue.map(a=>a.kind),['mc.stop']);
 if(late){const before=clone(r.memory);r.receipt(uncertain,late);assert.deepEqual(r.memory,before,'late old receipt has no authority');}
 r.next();assert.deepEqual(r.queue.map(a=>a.kind),['mc.query']);
 r.pump();assert.equal(r.memory.job.status,'done');assert.deepEqual(r.world,baseline.world);
 assert.equal(r.stock,8);assert.equal(r.hand,null);assert.equal(r.places.length,12);
 assert.equal(r.memory.job.completed.length,12);assert.equal(r.memory.job.placed+r.memory.job.skipped,12);
});
test('current world, not completed cursor: removed wall cell is rebuilt and conserved',()=>{
 const r=rig();while(r.memory.job.completed.length<4)r.next();
 r.removeCell(r.memory.job.completed[0]);r.resume();r.pump();
 assert.deepEqual(r.world,baseline.world);assert.equal(r.stock,8);assert.equal(r.memory.job.status,'done');
});
for(const [label,override] of [['old',{nowMs:1101}],['clock-regression',{nowMs:99}],['claim-change',{claimRevision:'claim-v2'}]])test(`${label}: stop before a single owner question; no work`,()=>{
 const r=rig();r.resume({...admission,...override});r.next();r.pump();
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.replies.length,1);assert.match(r.replies[0],/confirmation/);
 assert.equal(r.places.length,0);assert.equal(r.stock,20);r.event('job.tick',{});assert.deepEqual(r.queue,[]);
});
test('legacy checkpoint without a binding asks, never silently authorizes',()=>{
 const r=rig({binding:false});r.resume();r.pump();assert.equal(r.memory.job.status,'needs-help');assert.equal(r.replies.length,1);
});
test('stop failures, wrong-body and old IDs cannot release the recovery barrier or steal job',()=>{
 const r=rig(),old=r.queue[0];r.resume();const stop=r.queue.shift(),before=clone(r.memory);
 for(const e of [
  {kind:'mc.result',body:'other',correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped'}},
  {kind:'mc.result',body,correlation_id:old.correlation_id,payload:{status:'done',code:'queried'}},
  {kind:'job.tick',body},
  ...['build','haul','mine','move-block'].map(kind=>({kind:'job.start',body,payload:{id:'steal',kind,params}})),
  {kind:'build.context',body,payload:{...context,claimRevision:'changed'}},
  {kind:'mine.context',body,payload:{}},
 ]){r.feed(e);assert.deepEqual(r.memory,before);assert.deepEqual(r.queue,[]);}
 r.receipt(stop,{status:'rejected',code:'killed'});assert.deepEqual(r.memory,before);
 r.receipt(stop,{status:'done',code:'stopped'});r.pump();assert.equal(r.memory.job.status,'done');
});
test('duplicate appearance does not restart, re-emit stop, or forget progress',()=>{
 const r=rig();r.resume();const before=clone(r.memory);r.event('body.appeared',admission);assert.deepEqual(r.memory,before);assert.equal(r.queue.length,1);
 r.pump();r.event('body.appeared',admission);assert.equal(r.memory.job.status,'done');assert.equal(r.queue.length,0);
});
test('malformed recovery fails closed until valid trusted admission; regular events cannot reopen it',()=>{
 const r=rig();r.resume({...admission,session:'bad:session'});assert.deepEqual(r.queue,[]);
 const before=clone(r.memory);r.event('job.tick',{});assert.deepEqual(r.memory,before);
 r.resume();r.pump();assert.equal(r.memory.job.status,'done');
});
test('unrelated observed held item asks without store/discard or fabricated empty hand',()=>{
 const r=rig();r.setHand({item:'minecraft:apple',count:1});r.resume();
 r.next();r.next();assert.equal(r.memory.job.status,'needs-help');assert.ok(!r.queue.some(a=>a.kind==='mc.store'));
 assert.deepEqual(r.hand,{item:'minecraft:apple',count:1});
});
test('a prior failed action remains banned; recovery cannot revive a killed/help job',()=>{
 const r=rig(),a=r.queue.shift();r.receipt(a,{status:'failed',code:'killed'});r.pump();
 const before=clone(r.memory);r.event('body.appeared',admission);assert.deepEqual(r.memory,before);
});
for(const reason of ['killed','removed','died','switched_off'])test(`body.gone ${reason} is terminal, not a transport outage`,()=>{
 const r=rig();r.event('body.gone',{reason});r.queue.length=0;
 r.event('transport.disconnected',{});const before=clone(r.memory);
 r.event('body.appeared',admission);assert.deepEqual(r.memory,before);assert.deepEqual(r.queue,[]);
 assert.equal(r.memory.available,false);assert.equal(r.memory.resumeEligible,false);
});
test('a bound age/claim cannot be refreshed by context while a job is live',()=>{
 const r=rig(),before=clone(r.memory);
 r.event('build.context',{createdAtMs:999,claimRevision:'claim-v2'});assert.deepEqual(r.memory,before);
 r.resume({...admission,claimRevision:'claim-v2'});r.pump();assert.equal(r.memory.job.status,'needs-help');
});
test('maximum wire body, session and safe sequence stay inside the action ID schema',()=>{
 const defs=JSON.parse(readFileSync(new URL('../../spec/v0.1/defs.json',import.meta.url),'utf8')).$defs;
 const longBody='h_'+'b'.repeat(defs.body_id.maxLength-2);
 let memory=initialMemory(longBody);
 const feed=(kind,payload,correlation_id)=>{const out=step({kind,body:longBody,payload,correlation_id},memory);memory=out.memory;return out;};
 feed('build.context',context);feed('job.start',{id:'bound',kind:'build',params});memory.sequence=1000000000000000;
 const out=feed('body.appeared',{...admission,session:'a'.repeat(32)});
 assert.equal(out.actions.length,1);assert.equal(out.actions[0].correlation_id.length,defs.action_id.maxLength);
 const query=feed('mc.result',{status:'done',code:'stopped'},out.actions[0].correlation_id);
 assert.equal(query.actions[0].correlation_id.length,defs.action_id.maxLength);
 const oversized=rig();oversized.resume({...admission,session:'a'.repeat(33)});assert.deepEqual(oversized.queue,[]);
 assert.equal(oversized.memory.recovery.phase,'invalid-context');
});
test('duplicate transport loss remains recoverable, including while awaiting a stop',()=>{
 for(const duringRecovery of [false,true]){
  const r=rig();if(duringRecovery)r.resume();
  r.event('transport.disconnected',{});r.event('transport.disconnected',{});
  assert.equal(r.memory.resumeEligible,true);
  r.resume({...admission,session:'after-repeated-loss'});assert.deepEqual(r.queue.map(a=>a.kind),['mc.stop']);
  r.pump();assert.equal(r.memory.job.status,'done');assert.equal(r.stock,8);assert.equal(r.places.length,12);
 }
});
test('session fence capacity fails closed without eviction',()=>{
 const r=rig(),m=clone(r.memory);m.buildSessions=Array.from({length:128},(_,i)=>`used-${i}`);r.restore(m);
 r.resume();assert.deepEqual(r.queue,[]);assert.equal(r.memory.recovery.phase,'session-limit');assert.deepEqual(r.memory.buildSessions,m.buildSessions);
 r.event('job.tick',{});assert.deepEqual(r.queue,[]);
});
for(const status of ['waiting-material','stopping-material'])test(`recovery owns a ${status} checkpoint until fresh stop and reads`,()=>{
 const r=rig(),m=clone(r.memory);m.job.status=status;m.inFlight=null;r.restore(m);
 r.event('transport.disconnected',{});r.resume();assert.deepEqual(r.queue.map(a=>a.kind),['mc.stop']);
 r.pump();assert.equal(r.memory.job.status,'done');assert.equal(r.stock,8);assert.equal(r.places.length,12);
});
test('second recovery gets new IDs even after a rolled-back sequence and ignores the earlier session',()=>{
 const r=rig();r.resume();r.next();r.next();
 const first=clone(r.memory);r.event('body.appeared',admission);assert.deepEqual(r.memory,first);
 const rolledBack=clone(r.memory);rolledBack.sequence=0;r.restore(rolledBack);
 r.resume({...admission,session:'fresh-again'});r.pump();assert.equal(r.memory.job.status,'done');
 assert.equal(r.stock,8);assert.equal(r.places.length,12);
});
