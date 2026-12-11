import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
function rig(t){
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  sidecar.emit('task.update',{tasks:[{id:'task',status:'in_progress',conversation_id:'thread'}],goals:[]});
  let pauses=0;
  const watchdog=startWatchdog({sidecar,body:'body',pause:async()=>{pauses++;return {paused:true};},schedule:()=>0,unschedule:()=>{}});
  t.after(()=>watchdog.close());
  return {watchdog,count:()=>pauses,emit:(id,receipt)=>sidecar.emit('action.result',{id,task_id:'task',body:'body',receipt})};
}
const zero={source:'adapter',result:{status:'done',evidence:{changed:0}}};
const controller=(status,removed,job_id='same-job')=>({value:{source:'controller',job_id,status,removed}});
test('unchanged cumulative controller mutations do not hide repeated terminal failures',async t=>{
  const r=rig(t);
  for(let i=0;i<31;i++)r.emit(String(i),controller('failed',1));
  await r.watchdog.tick();assert.equal(r.count(),1);
});
test('uncertain controller completion breaks stale zero streak',async t=>{
  const r=rig(t);
  for(let i=0;i<14;i++)r.emit(String(i),zero);
  r.emit('uncertain',controller('uncertain',0));r.emit('last',zero);
  await r.watchdog.tick();assert.equal(r.count(),0);
});
test('increasing cumulative controller totals and new job identities remain progress',async t=>{
  const r=rig(t);
  for(let i=1;i<40;i++)r.emit(String(i),controller('failed',i));
  await r.watchdog.tick();assert.equal(r.count(),0);
  for(let i=0;i<40;i++)r.emit('new'+i,controller('failed',1,'job'+i));
  await r.watchdog.tick();assert.equal(r.count(),0);
});
test('repeated running snapshots cannot reset a terminal failure streak with historical counts',async t=>{
  const r=rig(t);r.emit('first',controller('running',1));
  for(let i=0;i<15;i++){
    r.emit('failure'+i,controller('failed',1));r.emit('poll'+i,controller('running',1));
  }
  await r.watchdog.tick();assert.equal(r.count(),1);
});
test('done-shaped uncertain controller receipts with explicit counters break stale zeros',async t=>{
  for(const flags of [{done:false},{stop_unconfirmed:true},{done:false,stop_unconfirmed:true}]) {
    const r=rig(t);
    for(let i=0;i<14;i++)r.emit(String(i),zero);
    r.emit('uncertain',{value:{source:'controller',job_id:'build',status:'done',placed:0,...flags}});
    r.emit('last',zero);await r.watchdog.tick();assert.equal(r.count(),0);
  }
});

