import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {endpoint,bodyId,until} from '../../../connector/test/endpoint.mjs';
import {launch,selectOwnerHelper} from '../run-v4.mjs';
import {ownerWatchdogs,watchdogPause} from '../watchdog-control.mjs';
import {startWatchdog} from '../watchdog.mjs';
import {hudLabel} from '../hud.mjs';

const owner='p_owner', pip='h_pip', dot='h_dot', foreign='h_foreign';

test('owner-only startup discovers watchdogs and a Deck switch retains per-body Stop custody',async t=>{
  const sidecar=new Sidecar(), original=sidecar.emit, started=[], stopped=[], unscheduled=[], requests=[];
  const jobs=new Map([[pip,'pip-build'],[dot,'dot-build']]);
  const bridge={
    ready:true,
    connector:{routes:new Map()},
    bodies:new Map(),
    builds:{
      status:({body,job_id})=>({status:jobs.get(body)===job_id?'running':'done'}),
      stopJob:async (body,id)=>{assert.equal(jobs.get(body),id);stopped.push(body);jobs.delete(body);return {source:'adapter',result:{status:'done',code:'stopped'}};},
    },
  };
  const controller={request:async ({params})=>{
    requests.push([params.id,params.confirm]);
    return {result:{ready:true,kind:params.kind,id:params.id,request_id:'fixture'}};
  }};
  sidecar.pinThread('thread');
  const watchdog=ownerWatchdogs({sidecar,bridge,owner,
    isOwned:body=>bridge.ready && bridge.connector.routes.has(body) && bridge.bodies.get(body)?.owner.player===owner,
    pause:retireJobs=>watchdogPause(controller,{token:'fixture',getThread:()=>sidecar.thread,retireJobs}),
    startWatchdog:async options=>{
      started.push([options.body,options.owner]);
      return startWatchdog({...options,schedule:()=>options.body,unschedule:body=>unscheduled.push(body)});
    },
  });
  t.after(async()=>{await watchdog.close();sidecar.close();});
  await watchdog.sync([]);
  assert.deepEqual(started,[]);
  assert.equal(bridge.chatBody,undefined);
  const roster=[{body:pip,owner:{player:owner}},{body:foreign,owner:{player:'p_other'}}];
  for(const entry of roster){bridge.bodies.set(entry.body,entry);bridge.connector.routes.set(entry.body,{});}
  await watchdog.sync(roster);
  assert.deepEqual(started,[[pip,owner]]);
  const select=body=>sidecar.emit('state.update',{status:{body:selectOwnerHelper(bridge,owner,body),connected:true}});
  select(pip);
  sidecar.emit('task.update',{goals:[],tasks:['pip-task','dot-task','foreign-task'].map(id=>({id,conversation_id:'thread',status:'in_progress'}))});
  const receipt=(body,task_id,job_id,op,id)=>sidecar.emit('action.result',{body,task_id,op,id,args:{job_id},receipt:{source:'controller',job_id,status:'running',placed:0}});
  const admit=(body,task,job)=>receipt(body,task,job,'mc.build',job);
  const poll=(body,task,job,i)=>receipt(body,task,job,'mc.build_status',job+i);
  admit(pip,'pip-task','pip-build');
  for(let i=0;i<14;i++)poll(pip,'pip-task','pip-build',i);
  const dotEntry={body:dot,owner:{player:owner}};
  bridge.bodies.set(dot,dotEntry);bridge.connector.routes.set(dot,{});
  select(dot);
  // The first receipt can arrive before the next roster refresh.
  admit(dot,'dot-task','dot-build');
  admit(foreign,'foreign-task','foreign-build');
  await watchdog.sync([...roster,dotEntry]);
  assert.deepEqual(started,[[pip,owner],[dot,owner]]);
  assert.deepEqual(stopped,[]);

  poll(pip,'pip-task','pip-build',14);
  const presenceBeforeStall=sidecar.view.presence;
  await watchdog.tick();
  assert.deepEqual(stopped,[pip]);
  assert.equal(jobs.get(dot),'dot-build');
  assert.deepEqual(requests,[['pip-task',false],['pip-task',true]]);
  assert.equal(sidecar.view.status.watchdog,undefined);
  assert.equal(sidecar.view.presence,presenceBeforeStall);
  assert.equal(hudLabel(sidecar.view),presenceBeforeStall.label);
  select(pip);
  assert.equal(sidecar.view.status.watchdog.body,pip);
  select(dot);

  for(let i=0;i<15;i++)poll(dot,'dot-task','dot-build',i);
  await watchdog.tick();
  assert.deepEqual(stopped,[pip,dot]);
  assert.deepEqual(requests.slice(2),[['dot-task',false],['dot-task',true]]);
  assert.equal(sidecar.view.status.watchdog.body,dot);
  assert.equal(hudLabel(sidecar.view),'Paused: no net progress');

  await watchdog.close();
  await watchdog.close();
  assert.deepEqual(unscheduled,[pip,dot]);
  assert.equal(sidecar.emit,original);
});

const harness=process.env.AIDE2_HARNESS_V4;
test('launch without CRAFTMAX_BODY starts injected watchdogs as helpers arrive and closes each once',
  {skip:!harness,timeout:15_000},async t=>{
    const {workspace}=await import(pathToFileURL(join(resolve(harness),'controller/test/workspace.mjs')));
    const directory=workspace(['message-router']);
    const adapter=await endpoint(t,{bodies:[]});
    const first=bodyId(1),second=bodyId(2),started=[],closed=[];
    const owner=JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message.params.data.owner.player;
    const registry=join(directory,'registry.json'), prepared=readFileSync(registry);
    const tokenFile=join(directory,'adapter.token');
    writeFileSync(tokenFile,adapter.config.token,{mode:0o600});
    let runtime;
    t.after(async()=>{await runtime?.close();rmSync(directory,{recursive:true,force:true});});
    runtime=await launch({AIDE2_HARNESS_V4:harness,AIDE_WORKSPACE:directory,CRAFTMAX_OWNER:owner,
      ADAPTER_TOKEN_FILE:tokenFile,ADAPTER_URL:adapter.config.url,COMMAND_DECK_PORT:'0'},
    {startWatchdog:async ({body})=>{started.push(body);return {close:()=>closed.push(body)};}});
    assert.deepEqual(started,[]);
    await until(()=>adapter.latest?.seq===0 && adapter.messages.some(m=>m.method==='hello'));
    adapter.announce(adapter.latest,first);
    await until(()=>started.includes(first) && runtime.sidecar.view.status.body===first);
    adapter.announce(adapter.latest,second);
    await until(()=>runtime.bridge.bodies.has(second));
    const response=await fetch(runtime.origin+'/api/helper',{method:'POST',
      headers:{Origin:runtime.origin,'Content-Type':'application/json'},body:JSON.stringify({body:second})});
    assert.equal(response.status,200);
    assert.equal((await response.json()).body,second);
    await until(()=>started.includes(second));
    assert.deepEqual(started,[first,second]);
    assert.deepEqual(closed,[]);
    await runtime.close();
    await runtime.close();
    assert.deepEqual(closed,[first,second]);
    assert.deepEqual(readFileSync(registry),prepared);
  });
