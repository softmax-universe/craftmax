import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withContinuousFollow, liveFollowGoal } from '../../client-adapter/composite-body.mjs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
import { createTaskPort } from '../../client-adapter/task-port.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function fixture() {
  const calls=[], entity={position:{x:0,y:0,z:0}};
  const body={running:false,unwound:true,results:()=>[],start:s=>calls.push(['base',s]),advance(){},cancel(){},status:()=>null};
  const bot={players:{Owner:{entity}},pathfinder:{setGoal:g=>calls.push(['goal',g]),setMovements:m=>calls.push(['moves',m])},clearControlStates:()=>calls.push(['clear'])};
  const pf={Movements:class{},goals:{GoalFollow:class {constructor(e,d){this.entity=e;this.distance=d;}}}};
  return {body:withContinuousFollow(body,bot,pf),bot,entity,calls};
}
test('live target replans on one owner cell without shrinking its inherited end radius',()=>{
 const pf=require('mineflayer-pathfinder'),{Vec3}=require('vec3'),entity={position:new Vec3(.5,78,.5)};
 const original=new pf.goals.GoalFollow(entity,1),goal=liveFollowGoal(pf,entity,1);
 assert.equal(goal.hasChanged(),false);
 entity.position.x=1.01;
 assert.equal(original.hasChanged(),false,'the pinned default waits beyond one full cell');
 assert.equal(goal.hasChanged(),true);assert.equal(goal.x,1);assert.equal(goal.rangeSq,1);
 assert.equal(goal.isEnd(new Vec3(0,78,0)),true,'original end radius remains intact');
 assert.equal(goal.isEnd(new Vec3(-1,78,0)),false);
 entity.position.x=1.9;assert.equal(goal.hasChanged(),false,'no pointless subcell replans');
 entity.position.z=1.01;assert.equal(goal.hasChanged(),true);assert.equal(goal.z,1);
 entity.position.x=-.01;assert.equal(goal.hasChanged(),true);assert.equal(goal.x,-1);
});

test('continuous follow holds the actual live entity, releases before receipt and does not use base snapshot follow',async()=>{
  const f=fixture();
  f.body.start({kind:'follow',player:'Owner',dist:1,seconds:.08,tag:'f',sessionId:'s'});
  assert.equal(f.body.running,true); assert.equal(f.body.unwound,false);
  const goal=f.calls.find(c=>c[0]==='goal')[1];
  assert.equal(goal.entity,f.entity); f.entity.position.x=7; assert.equal(goal.entity.position.x,7);
  await sleep(120);
  assert.equal(f.body.running,false); assert.equal(f.body.unwound,true);
  assert.equal(f.body.results()[0].code,'time_up'); assert.equal(f.body.results()[0].cleanup,'released');
  assert.equal(f.calls.some(c=>c[0]==='base'),false);
  assert.deepEqual(f.calls.slice(-2),[['goal',null],['clear']]);
});
test('continuous follow cancellation cannot reacquire movement after release',async()=>{
  const f=fixture();
  f.body.start({kind:'follow',player:'Owner',dist:1,seconds:10,tag:'f',sessionId:'s'});
  f.body.cancel('stopped'); const n=f.calls.length;
  await sleep(80);
  assert.equal(f.body.results()[0].status,'cancelled');
  assert.equal(f.calls.slice(n).some(c=>c[0]==='goal'&&c[1]),false);
});
test('32 follow completions cannot hide later base receipts or break a fresh session port',async()=>{
 const f=fixture();
 for(let i=0;i<40;i++) {
   f.body.start({kind:'follow',player:'Owner',dist:1,seconds:0,tag:`f${i}`,sessionId:'s'});
   await Promise.resolve();
 }
 assert.equal(f.body.results().length,16,'follow history is bounded');
 // A real base executor receipt must remain visible alongside retained follows.
 let last;
 const base={running:false,unwound:true,results:()=>last?[last]:[],advance(){},cancel(){},
   start(spec){last={...spec,status:'done',code:'arrived',cleanup:'released'};}};
 const wrapped=withContinuousFollow(base,f.bot,{Movements:class{},goals:{GoalFollow:class{}}});
 for(let i=0;i<40;i++) {wrapped.start({kind:'follow',player:'Owner',dist:1,seconds:0,tag:`f${i}`,sessionId:'s'});await Promise.resolve();}
 for(const sessionId of ['s','new-session']) {
   const port=createTaskPort({body:wrapped,sessionId,pollMs:1,cleanupMs:20,
     frame:()=>({sessionId,connected:true,own:{dead:false},sequence:1})});
   assert.equal((await port.run('goto','mc.goto',{x:0,y:0,z:0})).code,'arrived');
   await port.close();assert.equal(port.quarantined,false);
 }
});
test('continuous follow fails closed on changed authenticated entity',async()=>{
  const f=fixture();
  f.body.start({kind:'follow',player:'Owner',dist:1,seconds:10,tag:'f',sessionId:'s'});
  f.bot.players.Owner.entity={position:{x:0,y:0,z:0}};
  await sleep(80); assert.equal(f.body.results()[0].status,'failed');
});
