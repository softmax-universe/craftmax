import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {controlHandler} from '../watchdog-control-coglet.mjs';
import {watchdogPause} from '../watchdog-control.mjs';

const task={revision:1,id:'task-one',status:'in_progress',goal_id:'goal-one',conversation_id:'deck-thread'};
const goal={id:'goal-one',status:'active'};
const event=(kind='task',id=kind==='goal'?goal.id:task.id)=>({type:'deck.watchdog.pause',id:'watchdog-request',params:{kind,id,thread:'deck-thread',token:'local-token'}});
function rig({tasks=[task],goals=[goal],update=async()=>({})}={}) {
  const calls=[];
  const handle=controlHandler({token:'local-token',publish:async e=>{
    calls.push(e);
    const answer=e.type==='task.list'?{tasks}:e.type==='goal.list'?{goals}:e.type==='watchdog.stall'?{}:await update(e);
    if(e.type==='task.update')tasks=tasks.map(task=>task.id===e.params.task_id?{...task,status:e.params.status}:task);
    return {result:{'factory/orchestrator':answer}};
  }});
  return {handle,calls};
}

test('task pause publishes blocked with pinned identity and awaits retirement acknowledgement',async()=>{
  let ack,done=false;
  const {handle,calls}=rig({update:()=>new Promise(resolve=>{ack=resolve;})});
  const pending=handle(event()).then(result=>{done=true;return result;});
  await turn();assert.equal(done,false);
  assert.deepEqual(calls.find(e=>e.type==='watchdog.stall').params,{kind:'task',id:task.id,paused:false});
  assert.deepEqual(calls.at(-1),{type:'task.update',id:'deck-watchdog:watchdog-request:task-one:1',params:{task_id:task.id,status:'blocked',conversation_id:'deck-thread',revision:1}});
  ack({});
  assert.deepEqual(await pending,{paused:true,kind:'task',id:task.id,status:'blocked',request_id:'deck-watchdog:watchdog-request'});
});

test('goal stall blocks only validated children without globally pausing the goal',async()=>{
  const {handle,calls}=rig({tasks:[task,{id:'other',status:'in_progress',goal_id:'another-goal',conversation_id:'foreign'}]});
  assert.equal((await handle(event('goal'))).paused,true);
  assert.deepEqual(calls.filter(e=>e.type.endsWith('.update')).map(e=>[e.type,e.params]),[['task.update',{task_id:task.id,status:'blocked',conversation_id:'deck-thread',revision:1}]]);
});

test('goal retirement never expands its validated task set during awaited publication',async()=>{
  const tasks=[{...task}],calls=[];
  const handle=controlHandler({token:'local-token',publish:async e=>{
    calls.push(e);
    if(e.type==='watchdog.stall' && !e.params.paused)tasks.push({...task,id:'new-foreign',conversation_id:'foreign'});
    return {result:{'factory/orchestrator':e.type==='task.list'?{tasks:[...tasks]}:e.type==='goal.list'?{goals:[goal]}:{}}};
  }});
  await assert.rejects(handle(event('goal')),error=>error.code==='conflict');
  assert.deepEqual(calls.filter(e=>e.type.endsWith('.update')).map(e=>e.params.task_id),[task.id]);
  assert.equal(calls.some(e=>e.type==='goal.update'),false);
});

test('revision conflicts and missing revisions never claim retirement',async()=>{
  const conflict=rig({update:async()=>{throw Object.assign(Error('revision conflict'),{code:'conflict'});}});
  await assert.rejects(conflict.handle(event()),e=>e.code==='conflict');
  assert.equal(conflict.calls.some(e=>e.type==='watchdog.stall' && e.params.paused),false);
  const missing=rig({tasks:[{...task,revision:undefined}]});
  await assert.rejects(missing.handle(event()),e=>e.code==='unavailable');
  assert.equal(missing.calls.some(e=>e.type.endsWith('.update')),false);
});

test('foreign, mixed, missing and terminal targets fail closed without an update',async()=>{
  for(const [tasks,goals,target,code] of [
    [[{...task,conversation_id:'foreign'}],[goal],event(),'out_of_scope'],
    [[task,{...task,id:'foreign',conversation_id:'foreign'}],[goal],event('goal'),'out_of_scope'],
    [[],[goal],event('goal'),'out_of_scope'],
    [[task],[],event('goal'),'not_found'],
    [[{...task,status:'done'}],[goal],event(),'conflict'],
  ]) {
    const {handle,calls}=rig({tasks,goals});
    await assert.rejects(handle(target),error=>error.code===code);
    assert.equal(calls.some(e=>e.type.endsWith('.update')),false);
  }
});

test('remote publishers, wrong capabilities and arbitrary patch fields have no authority',async()=>{
  const {handle,calls}=rig();
  await assert.rejects(handle(event(),'controller'),e=>e.code==='unsupported');
  await assert.rejects(handle({...event(),params:{...event().params,token:'wrong'}}),e=>e.code==='unsupported');
  await assert.rejects(handle({...event(),params:{...event().params,status:'active'}}),e=>e.code==='invalid');
  assert.deepEqual(calls,[]);
});

test('absence of orchestrator acknowledgment and explicit Factory failures are errors',async()=>{
  const missing=controlHandler({token:'local-token',publish:async()=>({result:{}})});
  await assert.rejects(missing(event()),e=>e.code==='unavailable');
  const failure={code:-32000,message:'Retirement fence unavailable',data:{code:'unavailable'}};
  const refused=controlHandler({token:'local-token',publish:async e=>e.type==='task.list'?{result:{'factory/orchestrator':{tasks:[task]}}}:{error:failure}});
  await assert.rejects(refused(event()),e=>e.code==='unavailable' && e.failure===failure);
});

test('Face receives detected stall when producer retirement fails',async()=>{
 const {handle,calls}=rig({update:async()=>{throw Error('retirement failed');}});
 await assert.rejects(handle(event()),/retirement failed/);
 assert.deepEqual(calls.filter(e=>e.type==='watchdog.stall').map(e=>e.params.paused),[false]);
});

test('host pause rejects missing thread, wrong target echoes and failed replies',async()=>{
  let called=false;
  const pause=watchdogPause({request:async()=>{called=true;}},{token:'local-token',getThread:()=>null});
  await assert.rejects(pause({kind:'task',id:'task-one'}),/pinned conversation/);assert.equal(called,false);
  for(const reply of [{result:{paused:true,kind:'task',id:'wrong',request_id:'id'}},{error:{message:'failed',data:{code:'conflict'}}}]) {
    await assert.rejects(watchdogPause({request:async()=>reply},{token:'local-token',getThread:()=> 'deck-thread'})({kind:'task',id:'task-one'}));
  }
});

for(const phase of ['detection','confirmation','retraction'])test(`explicit RPC errors from watchdog ${phase} propagate`,async()=>{
  const failure={code:-32000,message:'Watchdog publication refused',data:{code:'unavailable'}};
  const calls=[];
  let rejectPublication=true;
  let current={...task,status:phase==='detection'?'in_progress':'blocked'};
  const handle=controlHandler({token:'local-token',publish:async e=>{
    calls.push(e);
    if(e.type==='task.list')return {result:{'factory/orchestrator':{tasks:[current]}}};
    if(e.type==='task.update')current={...current,status:'blocked'};
    if(e.type==='watchdog.stall'){
      if(phase==='retraction' && e.params.paused && rejectPublication)current={...current,status:'in_progress'};
      if(rejectPublication && e.params.paused===(phase==='confirmation'))return {error:failure};
      return {result:{}};
    }
    return {result:{'factory/orchestrator':{}}};
  }});
  const request=event();
  if(phase!=='detection')request.params.confirm=true;
  await assert.rejects(handle(request),error=>error.failure===failure);
  assert.equal(calls.some(e=>e.type==='task.update'),phase==='detection');
  if(phase==='detection'){
    await assert.rejects(handle(request),error=>error.failure===failure);
    assert.deepEqual(calls.filter(e=>e.type==='task.update').map(e=>e.id),
      Array(2).fill('deck-watchdog:watchdog-request:task-one:1'));
    assert.equal(calls.some(e=>e.type==='watchdog.stall' && e.params.paused),false);
  }
  rejectPublication=false;
  current={...current,status:'blocked'};
  assert.equal((await handle(request)).paused,true);
});

test('detection notification failure still drains scoped native Stop without a pause ACK',async()=>{
  const order=[];
  let current={...task},failNotification=true;
  const handle=controlHandler({token:'local-token',publish:async e=>{
    if(e.type==='watchdog.stall'){
      assert.equal(e.params.paused,false);
      if(failNotification)return {error:{message:'Face unavailable',data:{code:'unavailable'}}};
    }
    if(e.type==='task.update'){
      assert.deepEqual(e.params,{task_id:task.id,conversation_id:task.conversation_id,revision:task.revision,status:'blocked'});
      current={...current,status:'blocked'};
      order.push('block');
    }
    return {result:{'factory/orchestrator':e.type==='task.list'?{tasks:[current]}:{}}};
  }});
  const controller={request:async e=>{
    try{return {result:await handle(e)};}
    catch(error){return {error:error.failure ?? {message:error.message,data:{code:error.code}}};}
  }};
  const jobs=[{controller:'builds',id:'owned'}];
  const pause=watchdogPause(controller,{token:'local-token',getThread:()=>task.conversation_id,retireJobs:async batch=>{
    assert.deepEqual(batch,jobs);
    assert.equal(current.status,'blocked');
    order.push('stop');
  }});
  const request={kind:'task',id:task.id,jobs};
  await assert.rejects(pause(request),error=>error.code==='unavailable');
  assert.deepEqual(order,['block','stop']);
  failNotification=false;
  assert.equal((await pause(request)).paused,true);
});
