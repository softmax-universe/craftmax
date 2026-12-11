import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';

const goal={id:'goal',status:'active'};
const job=(id='job',goal_id=goal.id)=>({id,goal_id,status:'in_progress',conversation_id:'thread'});
const receipt=changed=>({source:'adapter',result:{status:'done',evidence:{changed}}});
function setup(t,{pause}={}) {
  const sidecar=new Sidecar(32), calls=[];
  sidecar.pinThread('thread');
  const watchdog=startWatchdog({sidecar,body:'helper',pause:async target=>{calls.push(target);return pause?pause(target):{paused:true};},schedule:()=>1,unschedule:()=>{}});
  t.after(()=>watchdog.close());
  const update=(tasks=[job()],goals=[goal])=>sidecar.emit('task.update',{tasks,goals});
  const action=(id,task_id='job',changed=0)=>sidecar.emit('action.result',{id,task_id,body:'helper',receipt:receipt(changed)});
  update();
  return {sidecar,calls,watchdog,update,action};
}

test('goal window survives sequential completed jobs and ticks with no retained correlated task',async t=>{
  const s=setup(t);
  for(let i=0;i<15;i++) {
    s.update([job('job'+i)]);
    s.action('receipt'+i,'job'+i);
    // Model a bounded Factory task projection after unrelated newer tasks evict this job.
    s.update([{...job('job'+i),status:'done'}]);
    s.update(i===7?Array.from({length:200},(_,n)=>({...job('foreign'+n,'other'),conversation_id:'foreign',status:'done'})):[]);
    await s.watchdog.tick();
    assert.equal(s.calls.length,i===14?1:0);
  }
  assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
  assert.equal(s.sidecar.view.status.watchdog.consecutive,15);
});

for(const status of ['paused','done','failed','cancelled','missing'])test(`goal ${status} transition clears receipts even when resumed before the next tick`,async t=>{
  const s=setup(t);
  for(let i=0;i<14;i++)s.action('old'+i);
  s.update([],status==='missing'?[]:[{...goal,status}]);
  s.update([job('next')]);
  s.action('next0','next');
  await s.watchdog.tick();assert.deepEqual(s.calls,[]);
  for(let i=1;i<15;i++)s.action('next'+i,'next');
  await s.watchdog.tick();assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
  assert.equal(s.sidecar.view.status.watchdog.window,15);
});

test('a different active goal never inherits the old goal receipt window',async t=>{
  const s=setup(t);
  for(let i=0;i<14;i++)s.action('old'+i);
  s.update([job('next','new-goal')],[{...goal,status:'done'},{id:'new-goal',status:'active'}]);
  s.action('new0','next');
  await s.watchdog.tick();assert.deepEqual(s.calls,[]);
  for(let i=1;i<15;i++)s.action('new'+i,'next');
  await s.watchdog.tick();assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'new-goal'}]);
});

test('retained goal history still uses only its last 30 receipts and deduplicates across jobs',async t=>{
  const s=setup(t);
  for(let i=0;i<40;i++)s.action('progress'+i,'job',1);
  for(let i=0;i<14;i++)s.action('zero'+i);
  s.update([]);await s.watchdog.tick();
  s.update([job('next')]);
  for(let i=0;i<14;i++)s.action('zero'+i,'next');
  await s.watchdog.tick();assert.deepEqual(s.calls,[]);
  s.action('last','next');await s.watchdog.tick();
  assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
  assert.equal(s.sidecar.view.status.watchdog.window,30);
  assert.equal(s.sidecar.view.status.watchdog.consecutive,15);
});

test('clearing an inactive goal window preserves unacknowledged retirement retries',async t=>{
  let attempts=0;
  const s=setup(t,{pause:()=>{if(++attempts===1)throw Error('unconfirmed');return {paused:true};}});
  for(let i=0;i<15;i++)s.action('old'+i);
  await s.watchdog.tick();assert.equal(s.sidecar.view.status.watchdog.paused,false);
  s.update([],[{...goal,status:'paused'}]);
  await s.watchdog.tick();assert.equal(attempts,2);
  assert.equal(s.sidecar.view.status.watchdog.paused,true);
  s.update([job('resumed')]);
  // Cleared receipt IDs may be observed again, but none of the old zeros survive.
  for(let i=0;i<14;i++)s.action('old'+i,'resumed');
  await s.watchdog.tick();assert.equal(attempts,2);
  s.action('old14','resumed');await s.watchdog.tick();assert.equal(attempts,3);
  assert.equal(s.sidecar.view.status.watchdog.window,15);
});

test('goal-only state projection transitions also clear the receipt window synchronously',async t=>{
  const s=setup(t);
  for(let i=0;i<14;i++)s.action('old'+i);
  s.sidecar.emit('state.update',{goals:[{...goal,status:'paused'}]});
  s.sidecar.emit('state.update',{goals:[goal]});
  s.action('new');await s.watchdog.tick();assert.deepEqual(s.calls,[]);
});
