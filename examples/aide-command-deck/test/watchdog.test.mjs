import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar,observeController} from '../sidecar.mjs';
import {startWatchdog,progressEvidence} from '../watchdog.mjs';
import {hudLabel} from '../hud.mjs';
const root={tasks:[{id:'job',status:'in_progress',conversation_id:'thread'}],goals:[]};
const receipt=(n,status='done')=>({result:{source:'adapter',result:{status,evidence:{changed:Array.from({length:n},()=>({from:'air',to:'stone'}))}}}});
function setup(pause=async()=>({paused:true})) {
 const sidecar=new Sidecar();sidecar.pinThread('thread');sidecar.emit('task.update',root);
 let callback,interval,cleared=false;
 const watchdog=startWatchdog({sidecar,body:'h_test',pause,schedule:(f,ms)=>{callback=f;interval=ms;return 1;},unschedule:()=>{cleared=true;}});
 const action=(i,r=receipt(0),extra={})=>sidecar.emit('action.result',{id:String(i),task_id:'job',body:'h_test',receipt:r,...extra});
 return {sidecar,watchdog,action,get interval(){return interval;},get cleared(){return cleared;},callback};
}
test('15 completed zero changes pause one job at 20s and project stall to deck and Face HUD',async()=>{
 const calls=[];const s=setup(async target=>{calls.push(target);return {paused:true};});assert.equal(s.interval,20000);
 for(let i=0;i<14;i++)s.action(i);await s.watchdog.tick();assert.equal(calls.length,0);
 s.action(14);await s.watchdog.tick();assert.deepEqual(calls,[{kind:'task',id:'job'}]);
 const stall=s.sidecar.view.recent_events.findLast(e=>e.type==='watchdog.stall');assert.equal(stall.data.paused,true);assert.equal(stall.data.consecutive,15);
 assert.equal(hudLabel(s.sidecar.view),'Paused: no net progress');await s.watchdog.tick();assert.equal(calls.length,1);s.watchdog.close();assert.ok(s.cleared);
});
test('steady positive progress, intermittent progress and unknown success break zero streak',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
 for(let i=0;i<100;i++)s.action(i,receipt(i%10===0?1:0));await s.watchdog.tick();assert.equal(calls,0);
 s.action(100,{result:{source:'adapter',result:{status:'done',evidence:{distance:1}}}});
 for(let i=101;i<115;i++)s.action(i);await s.watchdog.tick();assert.equal(calls,0);s.watchdog.close();
});
test('repeated failures trigger, but positive partial changes prevent false stalls',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
 for(let i=0;i<30;i++)s.action(i,receipt(1,'failed'));await s.watchdog.tick();assert.equal(calls,0);
 for(let i=30;i<45;i++)s.action(i,{error:{message:'rejected',code:500}});await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
});
test('repeated deadline failures without mutation evidence trigger scoped retirement',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
 const timedOut={result:{source:'adapter',result:{status:'timed_out',code:'deadline',evidence:{position:{x:1,y:2,z:3}}}}};
 for(let i=0;i<14;i++)s.action(i,timedOut);
 await s.watchdog.tick();assert.equal(calls,0);
 s.action(14,timedOut);await s.watchdog.tick();assert.equal(calls,1);
 assert.equal(s.sidecar.view.status.watchdog.paused,true);s.watchdog.close();
});
test('timed-out partial changes and unknown adapter results break stale zero streaks',async()=>{
 for(const middle of [receipt(1,'timed_out'),{result:{source:'adapter',result:{status:'unknown'}}}]) {
  let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
  for(let i=0;i<14;i++)s.action(i);
  s.action(14,middle);s.action(15);await s.watchdog.tick();assert.equal(calls,0);
  for(let i=16;i<30;i++)s.action(i);await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
 }
});
test('task inactive and resumed between ticks starts a fresh window',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
 for(let i=0;i<14;i++)s.action(i);
 s.sidecar.emit('task.update',{tasks:[{...root.tasks[0],status:'blocked'}],goals:[]});
 s.sidecar.emit('task.update',root);s.action(14);await s.watchdog.tick();assert.equal(calls,0);
 for(let i=15;i<29;i++)s.action(i);await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
});
test('dedupe, scope and acknowledgments: no foreign or duplicate receipt streak',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
 for(let i=0;i<40;i++){s.action('same');s.action('other'+i,receipt(0),{task_id:'other'});s.action('body'+i,receipt(0),{body:'h_else'});s.action('admitted'+i,{status:'accepted'});}
 await s.watchdog.tick();assert.equal(calls,0);s.watchdog.close();
});
test('failed retirement is never claimed as paused and retries even after DB status changes',async()=>{
 let calls=0;const s=setup(async()=>{if(++calls===1)throw Error('refused');return {paused:true};});
 for(let i=0;i<15;i++)s.action(i);await s.watchdog.tick();assert.equal(s.sidecar.view.status.watchdog.paused,false);
 s.sidecar.emit('task.update',{tasks:[{...root.tasks[0],status:'blocked'}],goals:[]});await s.watchdog.tick();assert.equal(calls,2);assert.equal(s.sidecar.view.status.watchdog.paused,true);s.watchdog.close();
});
for(const terminal of [receipt(0),{result:{source:'local',result:{status:'cancelled'}}},{result:{source:'controller',job_id:'build',status:'failed',placed:0}}])
test(`observer binds publisher task and body to ${JSON.stringify(terminal)} before watchdog inspects`,async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};}),observe=observeController(s.sidecar);
 for(let i=0;i<15;i++){
  observe({kind:'event',name:'factory/builder/job',event:{id:'act'+i,type:'craftmax.act',params:{body:'h_test',op:'mc.dig',args:{x:1,y:2,z:3}}}});
  observe({kind:'event',name:'relay',event:{id:'result'+i,type:'answered',params:{request_id:'act'+i,...terminal}}});
 }
 await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
});
test('local cancellations and failed typed controller jobs reach the zero-progress window',async()=>{
 for(const r of [{source:'local',result:{status:'cancelled'}},{source:'controller',job_id:'build',status:'failed',placed:0}]) {
  let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
  for(let i=0;i<14;i++)s.action(i,{result:r});
  await s.watchdog.tick();assert.equal(calls,0);
  s.action(14,{result:r});await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
 }
});
test('controller mutations and uncertain completions break stale zeros without counting skipped cells',async()=>{
 for(const r of [
  {source:'controller',job_id:'build',status:'done',done:true,placed:10},
  {source:'controller',job_id:'clear',status:'failed',removed:1},
  {source:'controller',job_id:'build',status:'done',done:false,stop_unconfirmed:true},
  {source:'local',result:{status:'done'}}
 ]) {
  let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
  for(let i=0;i<14;i++)s.action(i);
  s.action(14,{result:r});s.action(15);await s.watchdog.tick();assert.equal(calls,0);
  for(let i=16;i<30;i++)s.action(i);await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
 }
 assert.equal(progressEvidence({source:'controller',status:'failed',skipped:20,cells_done:20}),'zero');
 assert.equal(progressEvidence({source:'controller',status:'running',placed:0}),'unknown');
});
test('controller admissions and observations do not manufacture a failure streak',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};});
 for(let i=0;i<30;i++)s.action(i,{source:'controller',status:'running',placed:0});
 await s.watchdog.tick();assert.equal(calls,0);s.watchdog.close();
});

test('evidence is transport bounded and observations cannot create zero progress',()=>{
 assert.equal(progressEvidence({source:'observation',status:'started'}),'unknown');
 assert.equal(progressEvidence(receipt(1,'failed')),'progress');
 assert.equal(progressEvidence(receipt(0)),'zero');
});

test('one active goal aggregates its zero-progress streak across correlated jobs',async()=>{
 const calls=[];const s=setup(async target=>{calls.push(target);return {paused:true};});
 const tasks=[{id:'job',goal_id:'goal',status:'in_progress',conversation_id:'thread'},{id:'job2',goal_id:'goal',status:'in_progress',conversation_id:'thread'}];
 s.sidecar.emit('task.update',{tasks,goals:[{id:'goal',status:'active'}]});
 for(let i=0;i<15;i++)s.action(i,receipt(0),{task_id:i%2?'job2':'job'});
 await s.watchdog.tick();assert.deepEqual(calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
 assert.equal(s.sidecar.view.status.watchdog.goal_id,'goal');s.watchdog.close();
});

test('active goal retains its receipt window between sequential jobs',async()=>{
 const calls=[];const s=setup(async target=>{calls.push(target);return {paused:true};});
 const a={...root.tasks[0],goal_id:'goal'};const goals=[{id:'goal',status:'active'}];
 s.sidecar.emit('task.update',{tasks:[a],goals});
 for(let i=0;i<14;i++)s.action(i);
 s.sidecar.emit('task.update',{tasks:[{...a,status:'done'}],goals});
 await s.watchdog.tick();assert.equal(calls.length,0);
 s.sidecar.emit('task.update',{tasks:[{...a,status:'done'},{...a,id:'next'}],goals});
 s.action(14,receipt(0),{task_id:'next'});await s.watchdog.tick();
 assert.deepEqual(calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);s.watchdog.close();
});
test('detected stall is visible before pending retirement resolves',async()=>{
 let resolve;const s=setup(()=>new Promise(r=>{resolve=r;}));
 for(let i=0;i<15;i++)s.action(i);
 const pending=s.watchdog.tick();assert.equal(s.sidecar.view.status.watchdog.paused,false);
 assert.equal(s.sidecar.view.recent_events.findLast(e=>e.type==='watchdog.stall').data.paused,false);
 resolve({paused:true});await pending;assert.equal(s.sidecar.view.status.watchdog.paused,true);s.watchdog.close();
});
test('recovered active work is not paused and another job can break a goal streak',async()=>{
 let calls=0;const s=setup(async()=>{calls++;throw Error('pre-apply refusal');});
 for(let i=0;i<15;i++)s.action(i);await s.watchdog.tick();assert.equal(calls,1);
 s.action(16,receipt(1));await s.watchdog.tick();assert.equal(calls,1);assert.equal(s.sidecar.view.status.watchdog,undefined);
 s.sidecar.emit('task.update',{tasks:[{...root.tasks[0],goal_id:'goal'},{id:'job2',goal_id:'goal',status:'in_progress',conversation_id:'thread'}],goals:[{id:'goal',status:'active'}]});
 for(let i=20;i<34;i++)s.action(i);s.action(34,receipt(1),{task_id:'job2'});
 for(let i=35;i<49;i++)s.action(i);await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
});
