import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {setImmediate as turn,setTimeout as delay} from 'node:timers/promises';
import {controlHandler} from '../watchdog-control-coglet.mjs';
import {prepareWatchdogControl,watchdogControllerClass,watchdogPause} from '../watchdog-control.mjs';
import {factoryTask} from '../factory.mjs';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';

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

const harness=resolve(process.env.AIDE2_HARNESS_V4 ?? fileURLToPath(new URL('../../../../harness',import.meta.url)));
const harnessPresent=existsSync(join(harness,'controller/controller.ts'));
for(const scenario of ['before first snapshot','steady progress','stale blocked projection','terminal','wrong thread','missing row','lookup error']) {
  test(`real standalone task watchdog: ${scenario}`,{skip:!harnessPresent},async t=>{
    const {Orchestrator}=await import(pathToFileURL(join(harness,'orchestrator/orchestrator.ts')));
    const {OrchestratorStore}=await import(pathToFileURL(join(harness,'orchestrator/store.ts')));
    const directory=mkdtempSync(join(tmpdir(),'deck-watchdog-liveness-'));
    const dbDirectory=join(directory,'data/factory/orchestrator');
    mkdirSync(dbDirectory,{recursive:true});
    const store=new OrchestratorStore(join(dbDirectory,'orchestrator.sqlite'));
    const orchestrator=new Orchestrator(store);
    const sidecar=new Sidecar(64);sidecar.pinThread('deck-thread');
    const stops=[],pauses=[];
    orchestrator.publishNow=(e,answered)=>{
      if(e.type==='coglet.stop')stops.push(e.params.instance);
      answered({result:e.type==='coglet.start'?{started:true}:{stopped:true}});
    };
    const task_id=store.handle('task.create',randomUUID(),{title:'Standalone',conversation_id:'deck-thread',status:'in_progress'},'speaker').task_id;
    let lookupFails=false;
    const handle=controlHandler({token:'local-token',publish:async e=>e.type==='watchdog.stall'?{result:{}}:
      {result:{'factory/orchestrator':await orchestrator.handle(e,'local-watchdog')}}});
    const watchdog=startWatchdog({sidecar,body:'helper',schedule:()=>1,unschedule:()=>{},
      resolveTask:id=>{
        if(lookupFails)throw Error('Store unavailable');
        return factoryTask(directory,id);
      },
      pause:target=>{
        pauses.push(target.id);
        return handle({...event('task',target.id),id:randomUUID()});
      }});
    t.after(()=>{watchdog.close();sidecar.close();orchestrator.closed();rmSync(directory,{recursive:true,force:true});});
    await orchestrator.staff();
    const running=factoryTask(directory,task_id);
    assert.equal(running.status,'in_progress');
    assert.equal(running.goal_id,null);
    for(let i=0;i<15;i++)sidecar.emit('action.result',{id:`receipt-${i}`,task_id,body:'helper',op:'mc.fill',
      receipt:{source:'adapter',result:{status:'done',evidence:{changed:scenario==='steady progress'?1:0}}}});

    if(scenario!=='before first snapshot' && scenario!=='steady progress') {
      const projected=scenario==='stale blocked projection'?{...running,status:'blocked'}:running;
      sidecar.emit('task.update',{tasks:[projected],goals:[]});
    } else assert.deepEqual(sidecar.view.tasks,[]);
    if(scenario==='terminal')store.handle('task.update',randomUUID(),{task_id,status:'done'},'speaker');
    if(scenario==='wrong thread')store.db.prepare('UPDATE tasks SET conversation_id=? WHERE id=?').run('foreign-thread',task_id);
    if(scenario==='missing row')store.db.prepare('DELETE FROM tasks WHERE id=?').run(task_id);
    const readStalls=()=>sidecar.view.recent_events.filter(e=>e.type==='watchdog.stall').map(e=>[e.data.task_id,e.data.consecutive,e.data.paused]);
    lookupFails=scenario==='lookup error';
    await watchdog.tick();
    const stalls=readStalls();
    if(scenario==='before first snapshot' || scenario==='stale blocked projection') {
      assert.deepEqual(stalls,[[task_id,15,false],[task_id,15,true]]);
      assert.deepEqual(pauses,[task_id]);
      assert.deepEqual(stops,[task_id]);
      assert.equal(factoryTask(directory,task_id).status,'blocked');
    } else {
      assert.deepEqual(stalls,[]);
      assert.deepEqual(pauses,[]);
      assert.deepEqual(stops,[]);
    }
    lookupFails=false;
    await watchdog.tick();
    assert.deepEqual(readStalls(),stalls);
  });
}

test('real v4 Orchestrator update cannot resolve before its retirement fence', {skip:!harnessPresent},async t=>{
  const {Orchestrator}=await import(pathToFileURL(join(harness,'orchestrator/orchestrator.ts')));
  const {OrchestratorStore}=await import(pathToFileURL(join(harness,'orchestrator/store.ts')));
  const store=new OrchestratorStore(':memory:');
  const orchestrator=new Orchestrator(store);t.after(()=>orchestrator.closed());
  const task_id=store.handle('task.create',randomUUID(),{title:'Owned',conversation_id:'deck-thread'},'speaker').task_id;
  const stops=[];
  orchestrator.publishNow=(e,answered)=>e.type==='coglet.start'?answered({result:{started:true}}):stops.push({e,answered});
  await orchestrator.staff();
  const handle=controlHandler({token:'local-token',publish:async e=>e.type==='watchdog.stall'?{result:{}}:({result:{'factory/orchestrator':await orchestrator.handle(e,'local-watchdog')}})});
  let answered=false;
  const paused=handle(event('task',task_id)).then(result=>{answered=true;return result;});
  await turn();assert.equal(answered,false);assert.equal(stops.length,1);
  assert.deepEqual(stops[0].e.params,{coglet:'builder',instance:task_id});
  stops[0].answered({result:{stopped:true}});
  await paused;assert.equal(answered,true);
  const changes=store.db.prepare('SELECT event FROM outbox').all().map(row=>JSON.parse(row.event));
  const change=changes.find(e=>e.type==='task.changed' && e.params.task.status==='blocked');
  assert.equal(change.params.requested_by,'local-watchdog');
  assert.equal(change.params.request_id,`deck-watchdog:watchdog-request:${task_id}:1`);
});

function git(cwd,args,input) {
  return execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=Test','-c','user.email=test@localhost',...args],{cwd,input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
}
function commitFiles(store,files) {
  const tree=git(store,['mktree'],Object.entries(files).map(([name,content])=>`100755 blob ${git(store,['hash-object','-w','--stdin'],content)}\t${name}\n`).join(''));
  return git(store,['commit-tree',tree],'Watchdog test fixture\n');
}

for(const kind of ['goal','task'])test(`real Controller ${kind} pause preserves registry/configs and unrelated producer`, {skip:!harnessPresent,timeout:20000},async t=>{
  const {Controller}=await import(pathToFileURL(join(harness,'controller/controller.ts')));
  const {OrchestratorStore}=await import(pathToFileURL(join(harness,'orchestrator/store.ts')));
  const directory=mkdtempSync(join(tmpdir(),'deck-watchdog-test-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const store=join(directory,'coglets.git');mkdirSync(store);git(store,['init','--bare','-q']);
  const orchestratorCommit=commitFiles(store,Object.fromEntries(['orchestrator.ts','store.ts','coglet.ts'].map(file=>[file,readFileSync(join(harness,'orchestrator',file))])));
  const builderCommit=commitFiles(store,{'builder.mjs':`#!/usr/bin/env node
import {writeFileSync} from 'node:fs';
writeFileSync(process.env.AIDE_COGLET_DATA+'/running','yes');
process.stdin.resume();
`});
  const config={builder_limit:2,provider:{model:'unchanged-model',key:'unchanged-private-config'}};
  const registry={factory:{config,members:{
    orchestrator:{mode:'daemon',commit:orchestratorCommit,entrypoint:'orchestrator.ts',publishes:['coglet.start','coglet.stop','goal.changed','task.changed'],subscribes:['task.list','goal.list','task.update','goal.update']},
    builder:{mode:'instanced',commit:builderCommit,entrypoint:'builder.mjs',publishes:[],subscribes:[]},
  }}};
  const registryBytes=JSON.stringify(registry,null,2);writeFileSync(join(directory,'registry.json'),registryBytes);
  mkdirSync(join(directory,'data/factory/orchestrator'),{recursive:true});
  const records=new OrchestratorStore(join(directory,'data/factory/orchestrator/orchestrator.sqlite'));
  const goal_id=records.handle('goal.create',randomUUID(),{title:'Deck work'},'speaker').goal_id;
  const task_id=records.handle('task.create',randomUUID(),{title:'Owned',goal_id,conversation_id:'deck-thread'},'speaker').task_id;
  const other_id=records.handle('task.create',randomUUID(),{title:'Unrelated',conversation_id:'foreign-thread'},'speaker').task_id;
  const otherBefore=records.read('task',other_id);records.db.close();
  const control=prepareWatchdogControl(directory);
  const DeckController=watchdogControllerClass(Controller,control);
  const observed=[];
  const beforeBootstrap=process.env.AIDE_BOOTSTRAP;
  process.env.AIDE_BOOTSTRAP=join(directory,'no-bootstrap');
  let controller;
  try {controller=new DeckController(directory,e=>observed.push(e));}
  finally {if(beforeBootstrap===undefined)delete process.env.AIDE_BOOTSTRAP;else process.env.AIDE_BOOTSTRAP=beforeBootstrap;}
  t.after(()=>controller.stop());
  const running=id=>existsSync(join(directory,'data/factory/builder',id,'running'));
  for(let i=0;i<200 && !(running(task_id) && running(other_id));i++)await delay(20);
  assert.ok(running(task_id));assert.ok(running(other_id));
  // The prepared file remains byte-identical, even across the real reload path.
  controller.reload();assert.equal(readFileSync(join(directory,'registry.json'),'utf8'),registryBytes);
  assert.deepEqual(controller.registry['factory/orchestrator'].config,config);
  const pause=watchdogPause(controller,{token:control.token,getThread:()=> 'deck-thread'});
  const result=await pause({kind,id:kind==='goal'?goal_id:task_id});
  assert.equal(result.paused,true);
  assert.equal(existsSync(join(directory,'instances/factory/builder',task_id)),false);
  assert.equal(existsSync(join(directory,'instances/factory/builder',other_id)),true);
  // Repeated ordinary reconciliation must not restart an acknowledged blocked job.
  for(let i=0;i<2;i++)await controller.request({type:'deck.watchdog.pause',id:randomUUID(),params:{kind:'task',id:task_id,thread:'deck-thread',token:control.token}});
  assert.equal(existsSync(join(directory,'instances/factory/builder',task_id)),false);
  assert.equal(existsSync(join(directory,'instances/factory/builder',other_id)),true);
  assert.equal(running(task_id),true); // blocked/paused work is retained, not purged
  const read=new OrchestratorStore(join(directory,'data/factory/orchestrator/orchestrator.sqlite'));t.after(()=>read.db.close());
  assert.equal(read.read('goal',goal_id).status,'active');
  assert.equal(read.read('task',task_id).status,'blocked');
  assert.deepEqual(read.read('task',other_id),otherBefore);
  const publication=observed.find(e=>e.kind==='event' && e.name===control.name && e.event?.type==='task.update');
  assert.equal(publication.event.params.task_id,task_id);
  assert.equal(publication.event.id.startsWith(result.request_id+':'+task_id+':'),true);
  assert.ok(observed.some(e=>e.kind==='call.start' && e.name===control.name && e.event?.type==='deck.watchdog.pause'));
  assert.ok(observed.some(e=>e.kind==='event' && e.name===control.name && e.event?.type==='watchdog.stall' && e.event.params.paused===true && e.event.params.id===(kind==='goal'?goal_id:task_id)));
  // Exercise the split typed path through the registered Controller as well.
  // A job first reported while confirmation is in flight must trigger another drain.
  const jobs=[{controller:'builds',id:'first'}], drained=[];
  let admitted=false;
  const typed=watchdogPause({request:async event=>{
    const pending=controller.request(event);
    if(event.params.verify_only && !admitted){
      admitted=true;
      jobs.push({controller:'clears',id:'late'});
    }
    return pending;
  }},{token:control.token,getThread:()=> 'deck-thread',retireJobs:async batch=>{drained.push(...batch);}});
  const beforeTyped=observed.length;
  const scope=kind==='goal'?{task_ids:[task_id]}:{};
  assert.equal((await typed({kind,id:kind==='goal'?goal_id:task_id,...scope,resolveJobs:()=>jobs})).paused,true);
  assert.deepEqual(drained,jobs);
  assert.equal(observed.slice(beforeTyped).some(e=>e.kind==='event' && e.event?.type==='watchdog.stall' && e.event.params.paused===true),false);
  assert.equal(readFileSync(join(directory,'registry.json'),'utf8'),registryBytes);
  await assert.rejects(pause({kind:'task',id:other_id}),e=>e.code==='out_of_scope');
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
