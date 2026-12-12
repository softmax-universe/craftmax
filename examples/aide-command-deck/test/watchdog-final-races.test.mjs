import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar,observeController} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
import {ownerWatchdogs,watchdogPause} from '../watchdog-control.mjs';
import {controlHandler} from '../watchdog-control-coglet.mjs';

async function setup(t,{goal=false}={}) {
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
      if(event.params.confirm===true)fixture.afterConfirm?.();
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
  fixture.zeros=prefix=>{
    for(let i=0;i<15;i++){
      fixture.beginZero(prefix+i);
      fixture.zero(prefix+i);
    }
  };
  fixture.zeros('zero-');
  fixture.paused=()=>sidecar.view.recent_events.some(e=>e.type==='watchdog.stall' && e.data.paused===true);
  return fixture;
}

test('resume after verify-list snapshot cannot publish pause for running successor',async t=>{
  const f=await setup(t);
  f.afterConfirm=()=>{f.resume();f.afterConfirm=undefined;};
  await f.tick();
  assert.equal(f.task.status,'in_progress');
  assert.equal(f.paused(),false);
});

test('active goal cannot lend 14 old-revision zeros to a resumed producer',async t=>{
  const f=await setup(t,{goal:true});
  // Clear the fixture's initial window and emit 14 fresh zeros in revision 1.
  f.task.goal_status='paused';
  f.lookupFailed=true;f.beginZero('outage');f.lookupFailed=false;
  f.task.goal_status='active';
  for(let i=0;i<14;i++){f.beginZero('original-'+i);f.zero('original-'+i);}
  Object.assign(f.task,{status:'blocked',revision:2});f.project();
  f.resume();f.project();
  f.beginZero('resumed-one');f.zero('resumed-one');
  await f.tick();
  assert.deepEqual(f.updates,[]);
});

test('old admission during a Factory lookup outage drains after resume',async t=>{
  const f=await setup(t);
  f.afterPrepare=()=>{
    f.afterPrepare=undefined;
    f.lookupFailed=true;f.begin('old-admission');f.lookupFailed=false;
    f.resume();
    f.admit('old-admission');
  };
  await f.tick();await f.tick();
  assert.deepEqual(f.stops,['old-admission']);
});