import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
const zero={source:'adapter',result:{status:'done',evidence:{changed:0}}};
const task=(id,goal_id)=>({id,goal_id,status:'in_progress',conversation_id:'thread'});
function rig(t,tasks,goals=[]) {
  const s=new Sidecar();s.pinThread('thread');const calls=[];
  let pause=async p=>{calls.push(p);return {paused:true};};
  const w=startWatchdog({sidecar:s,body:'body',schedule:()=>0,unschedule:()=>{},pause:p=>pause(p)});
  s.emit('task.update',{tasks,goals});t.after(()=>{w.close();s.close();});
  const send=(id,task_id,receipt=zero,op='mc.place')=>s.emit('action.result',{id,task_id,body:'body',op,receipt});
  return {s,w,calls,send,setPause:p=>{pause=p;}};
}
test('a foreign task status poll cannot acquire Stop ownership from a separate task window',async t=>{
  const r=rig(t,[task('sibling'),task('spinner')]);
  const receipt={value:{source:'controller',job_id:'sibling-job',status:'running',placed:0}};
  r.send('admit','sibling',receipt,'mc.build');
  for(let i=0;i<15;i++)r.send('poll'+i,'spinner',receipt,'mc.build_status');
  await r.w.tick();assert.equal(r.calls.length,1);
  assert.equal(r.calls[0].id,'spinner');assert.deepEqual(r.calls[0].resolveJobs(),[]);
});
test('standalone blocked producer retains a late admission until Stop confirmation',async t=>{
  const a=task('spinner'),r=rig(t,[a]);let stopped;
  r.setPause(async p=>{
    r.s.emit('task.update',{tasks:[{...a,status:'blocked'}],goals:[]});
    r.send('late','spinner',{value:{source:'controller',job_id:'late-job',status:'running',placed:0}},'mc.build');
    stopped=p.resolveJobs();return {paused:true};
  });
  for(let i=0;i<15;i++)r.send('zero'+i,'spinner');
  await r.w.tick();assert.deepEqual(stopped,[{controller:'builds',id:'late-job'}]);
});
test('bounded projection absence does not discard an active goal streak',async t=>{
  const a=task('spinner','goal'),g={id:'goal',status:'active'},r=rig(t,[a],[g]);
  for(let i=0;i<14;i++)r.send('zero'+i,'spinner');
  r.s.emit('task.update',{tasks:[],goals:Array.from({length:200},(_,i)=>({id:'other'+i,status:'active'}))});
  await r.w.tick();assert.equal(r.calls.length,0);
  r.s.emit('task.update',{tasks:[a],goals:[g]});r.send('last','spinner');
  await r.w.tick();assert.equal(r.calls.length,1);assert.equal(r.calls[0].id,'goal');
});

for(const lateProgress of [false,true])test(`standalone resume retains failed retirement (blocked progress: ${lateProgress})`,async t=>{
  const a=task('spinner'),r=rig(t,[a]),attempts=[];
  r.setPause(async target=>{
    attempts.push(target.id);
    if(attempts.length===1){
      r.s.emit('task.update',{tasks:[{...a,status:'blocked'}],goals:[]});
      if(lateProgress)r.send('late','spinner',{source:'adapter',result:{status:'done',evidence:{changed:1}}});
      throw Error('Stop unconfirmed');
    }
    return {paused:true};
  });
  for(let i=0;i<15;i++)r.send('zero'+i,'spinner');
  await r.w.tick();
  r.s.emit('task.update',{tasks:[a],goals:[]});
  await r.w.tick();
  assert.deepEqual(attempts,['spinner','spinner']);
  assert.equal(r.s.view.status.watchdog.paused,true);
});
