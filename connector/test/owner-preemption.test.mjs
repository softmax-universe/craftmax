import test from 'node:test';
import assert from 'node:assert/strict';
import { registration } from '../aide2.mjs';
import { recordedPreemption, replayPreemption } from './preemption-replay.mjs';
import { preemptionRig, until } from './preemption-rig.mjs';
import { endpoint, bodyId } from './endpoint.mjs';
import { Connector } from '../index.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const hello = registration({ routes: new Map([['h_fixture', { capabilities: { ops: ['mc.stop', 'mc.goto', 'mc.follow'] } }]]) });
test('hello teaches whole-job cancellation before body Stop and replacement', () => {
  for (const text of [hello.guide, hello.actuators.find(a => a.name === 'mc_stop').description]) {
    for (const fragment of ['goal_update', 'dropped', 'task_update', 'cancelled', 'await', 'terminal', 'unrelated', 'resume']) {
      assert.ok(text.includes(fragment), `missing ${fragment}`);
    }
  }
  assert.ok(hello.guide.includes('status/how-to'));
  assert.ok(hello.guide.includes('what was abandoned'));
  assert.ok(hello.guide.includes('come here'));
});
for (const scenario of ['come here', 'Come join me right here', 'stop', 'status/how-to']) {
  test(`recorded ${scenario}: cancellation ordering and unrelated-work control`, async () => {
    const steps = await recordedPreemption(scenario), calls = [];
    const results = await replayPreemption(steps, { bindings: {current_goal:'g_real',standalone_clear:'t_real'}, body:'h_live',
      ask:async(type,args)=>{calls.push([type,args]);return {};},
      act:async(op,args)=>{calls.push([op,args]);return {source:'adapter',result:{status:'done',code:op==='mc_stop'?'stopped':'arrived'}};},
      confirm:async text=>{assert.match(text,/Clear all stone structures/);calls.push(['confirm']);} });
    assert.ok(results.length);
    if (scenario === 'status/how-to') assert.deepEqual(calls, [['task.list',{}]]);
    else {
      assert.deepEqual(calls.slice(0,3).map(c=>c[0]),['goal.update','task.update','mc_stop']);
      assert.equal(calls[0][1].status,'dropped'); assert.equal(calls[1][1].status,'cancelled');
      assert.equal(calls.some(c=>c[1]?.task_id==='unrelated_research'),false);
      assert.equal(calls.some(c=>c[0]==='mc_goto'), scenario!=='stop');
    }
  });
}
for (const boundary of ['cancellation', 'stop']) {
  test(`recorded replacement cannot cross unresolved ${boundary}`, async () => {
    const calls=[];
    await assert.rejects(replayPreemption(await recordedPreemption('come here'), {
      bindings:{current_goal:'g_real',standalone_clear:'t_real'},body:'h_live',
      ask:async()=>{if(boundary==='cancellation')throw Error('fence unavailable');return {};},
      act:async op=>{calls.push(op);return {source:'local',code:'outcome_unknown'};},
      confirm:async()=>{calls.push('confirm');} }));
    assert.deepEqual(calls,boundary==='cancellation'?[]:['mc_stop']);
  });
}
test('recorded replacement requires terminal arrived, never retries a local refusal', async () => {
  const calls=[];
  await assert.rejects(replayPreemption(await recordedPreemption('come here'), {
    bindings:{current_goal:'g_real',standalone_clear:'t_real'},body:'h_live',
    ask:async()=>({}), confirm:async()=>{},
    act:async op=>{calls.push(op);return op==='mc_stop'
      ?{source:'adapter',result:{status:'done',code:'stopped'}}
      :{source:'local',result:{status:'cancelled',code:'paced'}};} }));
  assert.deepEqual(calls,['mc_stop','mc_goto']);
});
for(const failed of ['goal.update','task.update'])for(const reply of [{error:'refused'},{status:'unknown'},null]){
  test(`resolved ${failed} refusal/uncertainty cannot cross cancellation fence ${JSON.stringify(reply)}`,async()=>{
    const calls=[];
    await assert.rejects(replayPreemption(await recordedPreemption('come here'),{
      bindings:{current_goal:'g_real',standalone_clear:'t_real'},body:'h_live',
      ask:async type=>type===failed?reply:{},act:async op=>calls.push(op),confirm:async()=>calls.push('confirm')}));
    assert.deepEqual(calls,[]);
  });
}
for (const scenario of ['come here','stop']) {
  test(`actual v4 ${scenario}: retired builder cannot retake body after Stop`, {skip:!process.env.AIDE2_HARNESS_V4,timeout:30000},async t=>{
    const e=await endpoint(t,{ops:['mc.clear_area','mc.stop','mc.goto']});
    e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='mc.clear_area'
      ?{status:'done',code:'area_cleared',note:'',evidence:{changed:[],skipped:[],completed:0}}
      :m.method==='mc.goto'?{status:'done',code:'arrived',note:'',evidence:{pos:{x:1,y:78,z:0}}}
      :{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
    const c=new Connector({servers:[e.config],minIntervalMs:1});
    const r=await preemptionRig(t,c);
    const bindings=await r.create();
    await r.start(bodyId(1),{x:1,y:78,z:0,x2:3,y2:78,z2:0});
    await until(()=>e.applications.some(m=>m.method==='mc.clear_area'));
    const confirmations=[];
    await replayPreemption(await recordedPreemption(scenario),{...r,bindings,body:bodyId(1),
      confirm:async text=>confirmations.push(text),
      afterStop:async()=>{
        const n=e.applications.length;
        r.release(bindings.running_clear);
        await until(()=>existsSync(join(r.directory,'data/factory/builder',bindings.running_clear,'late-refused')));
        assert.equal(e.applications.length,n,'causally released old action never reaches adapter');
      }});
    const tasks=(await r.ask('task.list',{include_finished:true})).tasks;
    for(const id of ['running_clear','queued_clear','standalone_clear'])assert.equal(tasks.find(x=>x.id===bindings[id]).status,'cancelled');
    assert.equal(tasks.find(x=>x.id===bindings.unrelated_research).status,'blocked');
    assert.equal((await r.ask('goal.list',{include_finished:true})).goals[0].status,'dropped');
    assert.equal(e.applications.at(-1).method,scenario==='stop'?'mc.stop':'mc.goto');
    assert.equal(confirmations.length,1);
  });
}
