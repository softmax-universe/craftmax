import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar,observeController} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
import {ownerWatchdogs,watchdogPause} from '../watchdog-control.mjs';
import {controlHandler} from '../watchdog-control-coglet.mjs';

async function setup(t,{goal=false,initialZeros=15}={}) {
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  const task={id:'task',conversation_id:'thread',status:'in_progress',revision:1};
  const goals=goal?[{id:'goal',status:'active'}]:[];
  if(goal)Object.assign(task,{goal_id:'goal',goal_status:'active'});
  const jobs=new Map(),stops=[],updates=[],detections=[];
  const fixture={task,jobs,stops,updates,detections,owned:true};
  const builds={
    status:({job_id})=>({status:jobs.get(job_id),stop_unconfirmed:jobs.get(job_id)==='unconfirmed'}),
    active:(body,id)=>jobs.get(id)==='unconfirmed',
    async stopJob(body,id) {
      stops.push(id);
      if(fixture.rejectStop===id) {
        jobs.set(id,'unconfirmed');
        return {source:'adapter',result:{status:'rejected',code:'not_in_claim'}};
      }
      jobs.set(id,'done');
      return {source:'adapter',result:{status:'done',code:'stopped'}};
    },
  };
  const handle=controlHandler({token:'token',publish:async ({type,params})=>{
    let answer={};
    if(type==='task.list')answer={tasks:[{...task}]};
    if(type==='goal.list')answer={goals};
    if(type==='watchdog.stall')detections.push(params);
    if(type==='task.update'){
      assert.equal(params.revision,task.revision);
      updates.push(params.revision);
      if(task.status!=='blocked')Object.assign(task,{status:'blocked',revision:task.revision+1});
    }
    return {result:{'factory/orchestrator':answer}};
  }});
  const controller={async request(event) {
    try {
      const result=await handle(event);
      if(event.params.confirm===false)fixture.afterPrepare?.();
      return {result};
    } catch(error) {return {error:{message:error.message,data:{code:error.code}}};}
  }};
  const watchdog=ownerWatchdogs({sidecar,bridge:{builds},isOwned:()=>fixture.owned,
    resolveTask:id=>{
      if(fixture.lookupFailed)throw Error('Factory lookup unavailable');
      return id===task.id?{...task}:undefined;
    },
    startWatchdog:options=>startWatchdog({...options,schedule:()=>0,unschedule:()=>{}}),
    pause:retireJobs=>watchdogPause(controller,{token:'token',getThread:()=>sidecar.thread,retireJobs}),
  });
  t.after(async()=>{await watchdog.close();sidecar.close();});
  await watchdog.sync([{body:'body'}]);
  const observe=observeController(sidecar);
  const start=(id,actuator)=>observe({kind:'event',name:'factory/builder/task',
    event:{id,type:'act',params:{actuator,args:{body:'body'}}}});
  const result=(id,value)=>observe({kind:'event',name:'relay',
    event:{id:'reply-'+id,type:'answered',params:{request_id:id,value}}});
  fixture.begin=id=>start(id,'mc_build');
  fixture.beginZero=id=>start(id,'mc_torch');
  fixture.zero=id=>result(id,{source:'adapter',result:{status:'done',code:'lit',evidence:{placed:false}}});
  fixture.project=()=>sidecar.emit('task.update',{tasks:[{...task}],goals});
  fixture.admit=id=>{
    jobs.set(id,'running');
    result(id,{source:'controller',job_id:id,status:'running',placed:0});
  };
  fixture.resume=()=>Object.assign(task,{status:'in_progress',revision:task.revision+1});
  fixture.tick=()=>watchdog.tick();
  fixture.zeros=(prefix,count=15)=>{
    for(let i=0;i<count;i++){
      fixture.beginZero(prefix+i);
      fixture.zero(prefix+i);
    }
  };
  fixture.zeros('zero-',initialZeros);
  fixture.paused=()=>sidecar.view.recent_events.some(e=>e.type==='watchdog.stall' && e.data.paused===true);
  return fixture;
}

test('a goal preparation ACK cannot spend Stop on a resumed producer admission',async t=>{
  const f=await setup(t,{goal:true});
  f.begin('late-original');
  f.afterPrepare=()=>{
    f.afterPrepare=undefined;
    f.begin('while-blocked');
    f.resume();
    f.begin('successor');f.admit('successor');
    f.admit('late-original');
    f.admit('while-blocked');
  };
  await f.tick();
  assert.deepEqual(f.stops,['late-original','while-blocked']);
  assert.equal(f.jobs.get('successor'),'running');
  assert.equal(f.task.status,'in_progress');
  assert.equal(f.paused(),false);
  await f.tick();
  assert.deepEqual(f.updates,[1]);
  f.zeros('resumed-zero-');
  await f.tick();
  assert.deepEqual(f.stops,['late-original','while-blocked','successor']);
  assert.deepEqual(f.updates,[1,3]);
  assert.equal(f.paused(),true);
});

test('partial cancellation retries the original job after resume without reblocking the successor',async t=>{
  const f=await setup(t);
  for(const id of ['first','retry']){f.begin(id);f.admit(id);}
  f.rejectStop='retry';
  await f.tick();
  assert.deepEqual(f.stops,['first','retry']);
  assert.equal(f.paused(),false);
  f.resume();
  f.begin('successor');f.admit('successor');
  f.rejectStop=undefined;
  await f.tick();
  assert.deepEqual(f.stops,['first','retry','retry']);
  assert.deepEqual(f.updates,[1]);
  assert.equal(f.task.status,'in_progress');
  assert.equal(f.jobs.get('successor'),'running');
});

test('an existing observer reconciles an admission result during route loss',async t=>{
  const f=await setup(t);
  f.begin('during-outage');
  f.afterPrepare=()=>{
    f.owned=false;
    f.admit('during-outage');
    f.afterPrepare=undefined;
  };
  await f.tick();
  await f.tick();
  assert.deepEqual(f.stops,[]);
  assert.equal(f.paused(),false);
  f.owned=true;
  await f.tick();
  assert.deepEqual(f.stops,['during-outage']);
  assert.equal(f.paused(),true);
});

test('delayed ordinary zeros cannot retire a resumed producer',async t=>{
  const f=await setup(t);
  for(let i=0;i<15;i++)f.beginZero('old-'+i);
  Object.assign(f.task,{status:'blocked',revision:2});f.project();
  f.resume();f.project();
  f.begin('successor');f.admit('successor');
  for(let i=0;i<15;i++)f.zero('old-'+i);
  await f.tick();
  assert.deepEqual(f.updates,[]);
  assert.deepEqual(f.stops,[]);
  assert.equal(f.jobs.get('successor'),'running');
  f.zeros('fresh-');await f.tick();
  assert.deepEqual(f.updates,[3]);
  assert.deepEqual(f.stops,['successor']);
});

test('a correlated live admission reconciles after lookup fails at start',async t=>{
  const f=await setup(t);
  f.lookupFailed=true;f.begin('typed');f.lookupFailed=false;
  f.admit('typed');
  f.zeros('after-lookup-');
  await f.tick();await f.tick();
  assert.deepEqual(f.updates,[1]);
  assert.deepEqual(f.stops,['typed']);
  assert.equal(f.jobs.get('typed'),'done');
  assert.equal(f.paused(),true);
});

test('delayed zeros from an ACKed goal producer cannot restart retirement',async t=>{
  const f=await setup(t,{goal:true});
  for(let i=0;i<15;i++)f.beginZero('late-'+i);
  await f.tick();
  assert.equal(f.paused(),true);
  assert.deepEqual(f.updates,[1]);
  for(let i=0;i<15;i++)f.zero('late-'+i);
  await f.tick();
  assert.deepEqual(f.updates,[1]);
  assert.equal(f.detections.length,1);
});

test('a typed answer received during the lookup outage is reconciled on inspection',async t=>{
  const f=await setup(t);
  f.lookupFailed=true;f.begin('typed');f.admit('typed');f.lookupFailed=false;
  f.zeros('after-lookup-');
  await f.tick();
  assert.deepEqual(f.updates,[1]);
  assert.deepEqual(f.stops,['typed']);
  assert.equal(f.paused(),true);
});

for(const goal of [false,true])test(`an unseen block/resume invalidates old ${goal?'goal':'task'} zeros`,async t=>{
  const f=await setup(t,{goal,initialZeros:14});
  Object.assign(f.task,{status:'blocked',revision:2});
  f.resume();
  f.begin('successor');f.admit('successor');
  f.zeros('first-fresh-',1);
  await f.tick();
  assert.deepEqual(f.updates,[]);
  assert.deepEqual(f.stops,[]);
  assert.equal(f.jobs.get('successor'),'running');
  f.zeros('more-fresh-',14);
  await f.tick();
  assert.deepEqual(f.updates,[3]);
  assert.deepEqual(f.stops,['successor']);
  assert.equal(f.paused(),true);
});
