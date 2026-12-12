import test from 'node:test';
import assert from 'node:assert/strict';
import { Sidecar } from '../sidecar.mjs';
import { startWatchdog, progressEvidence } from '../watchdog.mjs';

for (const kind of ['build','clear']) test(`settled ${kind} polls cannot stop a live successor`, async t => {
  const sidecar = new Sidecar(); sidecar.pinThread('thread');
  sidecar.emit('task.update', { tasks: [{id:'task',status:'in_progress',conversation_id:'thread'}], goals:[] });
  const calls=[];
  const watchdog=startWatchdog({sidecar,body:'body',pause:async target=>{calls.push(target);return {paused:true};},schedule:()=>0,unschedule:()=>{}});
  t.after(()=>watchdog.close());
  let seq=0;
  const result=(op,job_id,status,count,done=false)=>sidecar.emit('action.result',{
    id:String(++seq),task_id:'task',body:'body',op,args:{job_id},
    receipt:{source:'controller',job_id,status,[kind==='build'?'placed':'removed']:count,done}
  });
  result('mc.'+kind,'old','running',0);
  result('mc.'+kind+'_status','old','done',10,true);
  result('mc.'+kind,'successor','running',0);
  for(let i=0;i<30;i++)result('mc.'+kind+'_status','old','done',10,true);
  await watchdog.tick();assert.deepEqual(calls,[]);
  // The real successor can still earn its own stall window.
  for(let i=0;i<15;i++)result('mc.'+kind+'_status','successor','running',0);
  await watchdog.tick();assert.equal(calls.length,1);
});

for(const moving of [false,true])test(`timed-out follow ${moving?'movement separates':'unchanged position earns'} zero streaks`,async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  sidecar.emit('task.update',{tasks:[{id:'task',status:'in_progress',conversation_id:'thread'}],goals:[]});
  let calls=0;
  const watchdog=startWatchdog({sidecar,body:'body',pause:async()=>{calls++;return {paused:true};},schedule:()=>0,unschedule:()=>{}});
  t.after(()=>watchdog.close());
  for(let i=0;i<16;i++)sidecar.emit('action.result',{id:String(i),task_id:'task',body:'body',op:'mc.follow',receipt:{source:'adapter',result:{status:'timed_out',code:'deadline',evidence:{pos:{x:moving?i:0,y:64,z:0}}}}});
  await watchdog.tick();assert.equal(calls,moving?0:1);
  // A completed follow may legitimately remain beside a stationary owner.
  const totals=new Map();
  for(let i=0;i<20;i++)assert.equal(progressEvidence({source:'adapter',result:{status:'done',code:'deadline_reached',evidence:{pos:{x:0,y:64,z:0}}}},totals,'task','mc.follow'),'unknown');
});
