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
 const stall=s.sidecar.view.recent_events.find(e=>e.type==='watchdog.stall');assert.equal(stall.data.paused,true);assert.equal(stall.data.consecutive,15);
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
test('observer binds publisher task and body to terminal reply before watchdog inspects',async()=>{
 let calls=0;const s=setup(async()=>{calls++;return {paused:true};}),observe=observeController(s.sidecar);
 for(let i=0;i<15;i++){
  observe({kind:'event',name:'factory/builder/job',event:{id:'act'+i,type:'craftmax.act',params:{body:'h_test',op:'mc.dig',args:{x:1,y:2,z:3}}}});
  observe({kind:'event',name:'relay',event:{id:'result'+i,type:'answered',params:{request_id:'act'+i,...receipt(0)}}});
 }
 await s.watchdog.tick();assert.equal(calls,1);s.watchdog.close();
});
test('evidence is transport bounded and observations cannot create zero progress',()=>{
 assert.equal(progressEvidence({source:'observation',status:'started'}),'unknown');
 assert.equal(progressEvidence(receipt(1,'failed')),'progress');
 assert.equal(progressEvidence(receipt(0)),'zero');
});
