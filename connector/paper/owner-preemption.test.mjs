// Owned disposable Paper story: real AIDE cancellation + recorded owner plans.
// No live model. Helper effects use only Connector; RCON is setup/independent grading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, until, sleep, distance, serverPos } from '../../driver/conformance/fixture.mjs';
import { Connector } from '../index.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
import { preemptionRig } from '../test/preemption-rig.mjs';
import { recordedPreemption } from '../test/preemption-replay.mjs';

for (const scenario of ['come here','stop']) {
  test(`Paper delegated clear -> owner ${scenario}: abandoned job stays cancelled`, {timeout:90000},async t=>{
    assert.ok(process.env.AIDE2_HARNESS_V4,'pinned AIDE2_HARNESS_V4 required');
    const f=await fixture(t), wire=[];
    f.c.close(); await f.c.whenClosed();
    const c=new Connector({servers:[{id:'paper',...endpointConfig()}],minIntervalMs:1,log:e=>wire.push(e)});
    t.after(()=>console.log('paper preemption diagnostic',JSON.stringify(wire.filter(e=>e.message?.result || e.message?.method==='mc.clear_area').slice(-8))));
    t.after(()=>c.stop());
    const r=await preemptionRig(t,c,{}, {speaker:true});
    assert.ok(c.routes.get(f.body).capabilities.ops.includes('mc.clear_area'),'enable CRAFTMAX_CLEAR_AREA=true before Paper startup');
    const bindings=await r.create();
    // Idle Allays return to their adapter anchor: RCON tp cannot position them.
    const positioned=await r.act('mc_goto',{body:f.body,args:{x:-4,y:80,z:0,r:1}});
    assert.equal(positioned.source,'adapter'); assert.equal(positioned.result.code,'arrived');
    await until(async()=>distance(await serverPos(f),{x:-4,y:80,z:0})<=1.1);
    await f.r.run('fill -4 78 0 7 78 7 stone');
    await until(()=>f.o.blockAt(-4,78,0)==='stone');
    await r.start(f.body,{x:-4,y:78,z:0,x2:7,y2:78,z2:7});
    await until(()=>typeof r.bridge.states.get(f.body)?.data.task==='string');
    await until(()=>wire.some(e=>e.direction==='to_runtime' && e.message?.method==='mc.state' && e.message.params.data.task));
    // Wait for a real committed block change before interrupting the long job.
    const clear=wire.find(e=>e.direction==='to_adapter' && e.message?.method==='mc.clear_area').message;
    await until(async()=>/Test passed/.test(await f.r.run('execute if block -4 78 0 air')),25000);
    await until(()=>f.o.blockAt(-4,78,0)==='air');
    assert.match(await f.r.run('execute if block 7 78 7 stone'),/Test passed/);
    assert.equal(r.bridge.states.get(f.body)?.data.task,clear.id,'same clear still running');
    assert.equal(wire.some(e=>e.direction==='to_runtime' && e.message?.id===clear.id),false,'clear has no terminal result yet');
    await f.r.run('tp Owner -8.0 78.0 0.0');
    await until(()=>distance(f.o.bot.entity.position,{x:-8,y:78,z:0})<0.2);

    let stopMark, frozenClient, stopPosition;
    const clientBox=()=>Array.from({length:96},(_,i)=>f.o.blockAt(-4+i%12,78,Math.floor(i/12)));
    // Owner chat now causes the actual unmodified Speaker's recorded tool run.
    const results=await r.speaker(await recordedPreemption(scenario),{bindings,body:f.body,request:scenario,
      afterStop:async()=>{
        stopMark=wire.length;
        await until(()=>r.bridge.states.get(f.body)?.data.task===null);
        stopPosition=await serverPos(f);
        const partial=wire.find(e=>e.direction==='to_runtime' && e.message?.id===clear.id)?.message.result;
        assert.ok(partial?.evidence.completed>0 && partial.evidence.completed<96,JSON.stringify(partial));
        assert.equal(partial.evidence.changed.length,partial.evidence.completed);
        await f.r.run('clone -4 78 0 7 78 7 50 78 0 replace');
        frozenClient=clientBox();
        r.release(bindings.running_clear);
        await until(()=>existsSync(join(r.directory,'data/factory/builder',bindings.running_clear,'late-refused')));
      }});
    const tasks=(await r.ask('task.list',{include_finished:true})).tasks;
    for(const id of ['running_clear','queued_clear','standalone_clear'])assert.equal(tasks.find(x=>x.id===bindings[id]).status,'cancelled');
    assert.equal(tasks.find(x=>x.id===bindings.unrelated_research).status,'blocked');
    assert.equal((await r.ask('goal.list',{include_finished:true})).goals[0].status,'dropped');
    assert.ok(results.some(x=>typeof x==='string' && x.includes('Abandoned Clear all stone structures')),'shared-thread reply names abandoned work');
    if(scenario==='come here') {
      assert.equal(results.at(-1).source,'adapter'); assert.equal(results.at(-1).result.code,'arrived');
      const expected=f.o.bot.entity.position;
      await until(async()=>distance(await serverPos(f),expected)<2.5,20000);
      await until(()=>distance(f.o.entityByUuid(f.e.uuid).position,expected)<2.5);
    } else {
      await sleep(1000);
      assert.ok(distance(await serverPos(f),stopPosition)<0.3,'stop stays stopped');
    }
    assert.match(await f.r.run('execute if blocks -4 78 0 7 78 7 50 78 0 all'),/Test passed/);
    assert.deepEqual(clientBox(),frozenClient,'client sees no resumed clearing');
    assert.equal(wire.slice(stopMark).filter(e=>e.message?.method==='mc.clear_area').length,0,'no job action after terminal Stop');
    console.log(JSON.stringify({story:'owner-job-preemption',scenario,wire:'pass',client:'pass',rcon:'pass',
      goal:'dropped',children:'cancelled',stalePublication:'retired_generation',reply:'shared-thread-confirmed',model:'authored-recorded-only'}));
  });
}
