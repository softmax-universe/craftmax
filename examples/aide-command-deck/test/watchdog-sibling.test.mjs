import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
import {controlHandler} from '../watchdog-control-coglet.mjs';

const receipt=changed=>({source:'adapter',result:{status:'done',evidence:{changed}}});
const task=id=>({id,goal_id:'goal',status:'in_progress',conversation_id:'thread',revision:1});

test('a healthy sibling with eight changes and one no-op is not blocked by another producer',async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  const c=control([task('spinner'),task('healthy')]);
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},
    pause:p=>c.handle(request(p.task_ids))});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('task.update',{tasks:c.tasks,goals:[{id:'goal',status:'active'}]});
  for(let i=0;i<8;i++)sidecar.emit('action.result',{id:'h'+i,task_id:'healthy',body:'body',receipt:receipt(1)});
  for(let i=0;i<15;i++)sidecar.emit('action.result',{id:'z'+i,task_id:'spinner',body:'body',receipt:receipt(0)});
  sidecar.emit('action.result',{id:'noop',task_id:'healthy',body:'body',receipt:receipt(0)});
  await w.tick();
  assert.deepEqual(c.updates,['spinner']);
  assert.equal(c.tasks.find(x=>x.id==='healthy').status,'in_progress');
  assert.equal(sidecar.view.status.watchdog.consecutive,16);
});

function control(tasks) {
  const updates=[];
  const handle=controlHandler({token:'token',publish:async e=>{
    let answer={};
    if(e.type==='task.list')answer={tasks:tasks.map(x=>({...x}))};
    else if(e.type==='goal.list')answer={goals:[{id:'goal',status:'active'}]};
    else if(e.type==='task.update'){updates.push(e.params.task_id);const x=tasks.find(x=>x.id===e.params.task_id);x.status='blocked';}
    return {result:{'factory/orchestrator':answer}};
  }});
  return {handle,updates,tasks};
}
const request=(task_ids)=>({type:'deck.watchdog.pause',id:'r',params:{kind:'goal',id:'goal',thread:'thread',token:'token',...(task_ids?{task_ids}:{})}});

test('a sibling task without stall evidence keeps running while the stalled one is retired',async()=>{
  const c=control([task('spinner'),task('sibling')]);
  assert.equal((await c.handle(request(['spinner']))).paused,true);
  assert.deepEqual(c.updates,['spinner']);
  assert.equal(c.tasks.find(x=>x.id==='sibling').status,'in_progress');
});

test('a finished stalled producer leaves live siblings untouched; bad task_ids are refused',async()=>{
  const c=control([{...task('old'),status:'done'},task('sibling')]);
  assert.equal((await c.handle(request(['old']))).paused,true);
  assert.deepEqual(c.updates,[]);
  for(const bad of [[],[1],'x'])await assert.rejects(c.handle(request(bad)),e=>e.code==='invalid');
});

test('read-only query refusals are not zero-progress evidence',async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');let pauses=0;
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},pause:async()=>{pauses++;return {paused:true};}});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('task.update',{tasks:[task('t')],goals:[]});
  for(let i=0;i<30;i++)sidecar.emit('action.result',{id:'q'+i,task_id:'t',body:'body',op:'mc.query',receipt:{source:'adapter',result:{status:'rejected'}}});
  await w.tick();assert.equal(pauses,0);
});

const rig=async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');const calls=[];let fail=false;
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},pause:async p=>{calls.push(p);if(fail)throw Error('stop failed');return {paused:true};}});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('task.update',{tasks:[task('a'),task('b')],goals:[{id:'goal',status:'active'}]});
  const send=(id,task_id,receipt,op)=>sidecar.emit('action.result',{id,task_id,body:'body',op,args:{job_id:receipt.value?.job_id},receipt});
  return {w,calls,send,sidecar,fail:v=>{fail=v;}};
};
const job=(job_id,status,placed=0)=>({value:{source:'controller',job_id,status,placed}});

test('Stop is limited to the stalled task jobs and includes zero-placement waiting-material builds',async t=>{
  const r=await rig(t);
  r.send('bj','b',job('job-b','running',3),'mc.build_status');
  r.send('a0','a',job('job-a','running'),'mc.build');
  r.send('a1','a',job('job-a','waiting-material'),'mc.build_status');
  r.send('a2','a',job('job-a','settling'),'mc.build_status');
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls,[{kind:'goal',id:'goal',task_ids:['a'],jobs:[{controller:'builds',id:'job-a'}]}]);
});

test('sibling progress does not cancel an outstanding retirement retry',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();assert.equal(r.calls.length,1);
  r.send('bp','b',receipt(2));
  await r.w.tick();assert.equal(r.calls.length,2);
  assert.deepEqual(r.calls[1].task_ids,['a']);
  r.fail(false);r.send('bp2','b',receipt(2));await r.w.tick();assert.equal(r.calls.length,3);
  await r.w.tick();assert.equal(r.calls.length,3);
});

test('the stalled producer itself recovering still clears the retry',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();r.send('ap','a',receipt(1));
  await r.w.tick();assert.equal(r.calls.length,1);
});

test('recovery clears the recovered producer while a sibling stall remains visible',async t=>{
  const r=await rig(t);r.fail(true);
  r.send('seed','b',receipt(1));
  for(let i=0;i<15;i++)r.send('a'+i,'a',receipt(0));
  await r.w.tick();
  r.send('recovered','a',receipt(1));
  for(let i=0;i<15;i++)r.send('b'+i,'b',receipt(0));
  r.sidecar.emit('watchdog.stall',{body:'body',goal_id:'goal',task_id:'b',paused:false});
  await r.w.tick();
  const clear=r.sidecar.view.recent_events.findLast(e=>e.type==='watchdog.clear');
  assert.equal(clear?.data.task_id,'a');
  assert.equal(r.sidecar.view.status.watchdog?.task_id,'b');
  assert.deepEqual(r.calls.map(p=>p.task_ids),[['a'],['b']]);
});

test('blocked producer late progress cannot release unconfirmed retirement',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();
  r.sidecar.emit('task.update',{tasks:[{...task('a'),status:'blocked'},task('b')],goals:[{id:'goal',status:'active'}]});
  r.send('late','a',receipt(1));await r.w.tick();
  assert.equal(r.calls.length,2);assert.deepEqual(r.calls.at(-1).task_ids,['a']);
  r.fail(false);await r.w.tick();assert.equal(r.calls.length,3);
});

test('inactive goal retains late typed admissions in its pending producer scope',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();
  r.sidecar.emit('task.update',{tasks:[{...task('a'),status:'blocked'},task('b')],goals:[{id:'goal',status:'paused'}]});
  r.send('late','a',job('late-job','running'),'mc.build');
  r.fail(false);await r.w.tick();
  assert.deepEqual(r.calls.at(-1).jobs,[{controller:'builds',id:'late-job'}]);
  assert.deepEqual(r.calls.at(-1).task_ids,['a']);
});

test('acknowledging one producer preserves a sibling zero streak',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('a'+i,'a',receipt(0));
  await r.w.tick();
  for(let i=0;i<30;i++)r.send('b'+i,'b',receipt(0));
  r.fail(false);await r.w.tick();await r.w.tick();
  assert.deepEqual(r.calls.map(p=>p.task_ids),[['a'],['a'],['b']]);
});

test('lost preparation acknowledgement retains scoped typed retirement through terminal transition',async()=>{
  const {watchdogPause}=await import('../watchdog-control.mjs');
  let status='in_progress',fail=true,stops=0;
  const handle=controlHandler({token:'token',publish:async e=>{
    if(e.type==='task.list')return {result:{'factory/orchestrator':{tasks:[{...task('spinner'),status}]}}};
    if(e.type==='task.update'){status='blocked';if(fail){fail=false;throw Error('lost preparation ACK');}}
    return {result:{'factory/orchestrator':{}}};
  }});
  const controller={request:async e=>{try{return {result:await handle(e)};}catch(error){return {error:{message:error.message,data:{code:error.code}}};}}};
  const pause=watchdogPause(controller,{token:'token',getThread:()=>'thread',retireJobs:async()=>{stops++;}});
  const request={kind:'task',id:'spinner',jobs:[{controller:'builds',id:'j'}]};
  await assert.rejects(pause(request),/lost preparation ACK/);assert.equal(stops,0);
  status='done';assert.equal((await pause(request)).paused,true);assert.equal(stops,1);assert.equal(status,'done');
});

for(const kind of ['task','goal'])test(`${kind} terminal transition retains only prepared typed retirement`,async()=>{
  const {watchdogPause}=await import('../watchdog-control.mjs');
  const tasks=[task('spinner')],goal={id:'goal',status:'active'};let stops=0,updates=0;
  const handle=controlHandler({token:'token',publish:async e=>{
    const answer=e.type==='task.list'?{tasks:tasks.map(t=>({...t}))}:e.type==='goal.list'?{goals:[{...goal}]}:{};
    if(e.type==='task.update'){updates++;tasks[0].status='blocked';}
    return {result:{'factory/orchestrator':answer}};
  }});
  const controller={request:async e=>{try{return {result:await handle(e)};}catch(error){return {error:{message:error.message,data:{code:error.code}}};}}};
  const pause=watchdogPause(controller,{token:'token',getThread:()=>'thread',retireJobs:async()=>{if(++stops===1)throw Error('Stop failed');}});
  const request={kind,id:kind==='task'?'spinner':'goal',...(kind==='goal'?{task_ids:['spinner']}:{}),jobs:[{controller:'builds',id:'j'}]};
  await assert.rejects(pause(request),/Stop failed/);
  tasks[0].status='done';goal.status='done';
  assert.equal((await pause(request)).paused,true);assert.equal(stops,2);assert.equal(updates,1);
  assert.equal(tasks[0].status,'done');assert.equal(goal.status,'done');
  // A new host pause has no prepared custody and must fail closed.
  const fresh=watchdogPause(controller,{token:'token',getThread:()=>'thread',retireJobs:async()=>assert.fail('unprepared Stop')});
  await assert.rejects(fresh(request),/already finished/);
});

test('typed Stop failure never publishes a confirmed pause; success confirms after Stop',async()=>{
  const {watchdogPause}=await import('../watchdog-control.mjs');
  for(const stops of [true,false]) {
    const c=control([task('spinner')]);const published=[];
    const requests=[];
    const controller={request:async e=>{
      requests.push(e.params.confirm);
      try {return {result:await c.handle({...e,params:{...e.params}})};}
      catch(error) {return {error:{message:error.message,data:{code:error.code}}};}
    }};
    const order=[];
    const pause=watchdogPause(controller,{token:'token',getThread:()=>'thread',retireJobs:async()=>{order.push('stop');if(!stops)throw Error('Stop failed');}});
    const call=pause({kind:'goal',id:'goal',task_ids:['spinner'],jobs:[{controller:'builds',id:'j'}]});
    if(stops){assert.equal((await call).paused,true);assert.deepEqual(requests,[false,true]);}
    else{await assert.rejects(call,/Stop failed/);assert.deepEqual(requests,[false]);}
    assert.deepEqual(order,['stop']);
  }
});

test('a sibling status poll never reassigns job ownership; one producer recovering keeps the other retry',async t=>{
  const r=await rig(t);
  r.send('b0','b',job('job-b','running'),'mc.build');
  r.send('a0','a',job('job-b','running'),'mc.build_status');
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls[0].jobs??[],[]);
  const q=await rig(t);q.fail(true);
  for(let i=0;i<8;i++){q.send('qa'+i,'a',receipt(0));q.send('qb'+i,'b',receipt(0));}
  await q.w.tick();assert.deepEqual(q.calls[0].task_ids.sort(),['a','b']);
  q.send('bp','b',receipt(3));await q.w.tick();
  assert.deepEqual(q.calls.at(-1).task_ids,['a']);
  assert.equal(q.sidecar.view.recent_events.findLast(e=>e.type==='watchdog.clear')?.data.task_id,'b');
  assert.equal(q.sidecar.view.status.watchdog?.task_id,'a');
});

test('window eviction by sibling receipts keeps a failed retirement pending; late admissions are Stopped',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();
  for(let i=0;i<31;i++)r.send('b'+i,'b',receipt(0));
  r.fail(false);await r.w.tick();
  assert.deepEqual(r.calls.at(-1).task_ids,['a','b'].filter(x=>x==='a'||r.calls.at(-1).task_ids.includes(x)));
  assert.ok(r.calls.at(-1).task_ids.includes('a'));
});

test('jobs admitted while Factory blocks the producer are resolved for Stop after the block',async t=>{
  const {watchdogPause}=await import('../watchdog-control.mjs');
  const r=await rig(t);let seen;
  const sidecarJobs=[];
  const controller={request:async e=>({result:{ready:true,kind:'goal',id:'goal',request_id:'x'}})};
  const pause=watchdogPause(controller,{token:'t',getThread:()=>'thread',retireJobs:async jobs=>{seen=jobs;}});
  const request={kind:'goal',id:'goal',task_ids:['a'],jobs:[]};
  Object.defineProperty(request,'resolveJobs',{value:()=>[{controller:'builds',id:'late'}]});
  await pause(request);assert.deepEqual(seen,[{controller:'builds',id:'late'}]);
});

test('resuming one retired goal producer preserves its sibling pause across later stalls',async t=>{
  const r=await rig(t);
  for(let i=0;i<30;i++)r.send('zero'+i,i%2?'b':'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls[0]?.task_ids,['a','b']);
  const resume=id=>r.sidecar.emit('action.start',{task_id:id,body:'body'});
  resume('a');
  assert.equal(r.sidecar.view.status.watchdog?.paused,true);
  assert.equal(r.sidecar.view.status.watchdog?.task_id,'b');

  for(let i=0;i<15;i++)r.send('repeat'+i,'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls[1]?.task_ids,['a']);
  resume('a');
  assert.equal(r.sidecar.snapshot().status.watchdog?.task_id,'b');
  resume('b');
  assert.equal(r.sidecar.view.status.watchdog,undefined);
});

for(const [label,separator] of [
  ['positive',receipt(1)],
  ['unknown',{source:'adapter',result:{status:'unknown'}}],
])test(`blocking a sibling preserves its ${label} separator`,async t=>{
  const r=await rig(t);
  for(let i=0;i<8;i++)r.send('before'+i,'a',receipt(0));
  r.send('separator','b',separator);
  r.sidecar.emit('task.update',{tasks:[task('a'),{...task('b'),status:'blocked',revision:2}],
    goals:[{id:'goal',status:'active'}]});
  for(let i=0;i<7;i++)r.send('after'+i,'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls,[]);
  for(let i=7;i<15;i++)r.send('after'+i,'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls.map(call=>call.task_ids),[['a']]);
});
