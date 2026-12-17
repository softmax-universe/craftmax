import '../../minds/test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {turnDeadlineAudit,stalledTurn} from '../replay/turn-deadline.mjs';
import {lines} from '../../minds/replies/index.js';

for (const entrypoint of ['instructions','replies']) {
  for (const reject of [false,true]) {
    test(`${entrypoint}: recorded 30s ${reject?'reject':'resolve'} is refused once at configured deadline`,async()=>{
      const trace=await turnDeadlineAudit({entrypoint,reject});
      assert.equal(trace.beforeLate.deliveryTime,1_000);
      assert.equal(trace.beforeLate.providerSettled,false);
      assert.equal(trace.beforeLate.aborted,true);
      assert.equal(trace.events.length,1);
      assert.equal(trace.events[0].payload.error.code,'model_max_wall_timeout');
      assert.equal(Object.hasOwn(trace.events[0].payload,'reply'),false);
      assert.deepEqual(trace.actions.map(a=>a.kind),['llm.complete','mc.reply']);
      assert.equal(trace.actions[1].payload.text,entrypoint==='instructions'?'I could not read a safe job.':lines.decline);
      assert.equal(trace.events[0].correlation_id,trace.actions[0].correlation_id);
      assert.deepEqual(trace.actions,trace.beforeLate.actions);
      assert.deepEqual(trace.events,trace.beforeLate.events);
      assert.equal(trace.calls.length,1);
      assert.equal(trace.providerSettled,true);
      assert.equal(trace.timers,0);
      assert.equal(trace.job,null);
      assert.equal(trace.pending,null);
    });
    for (const cancel of ['stop','custody']) {
      test(`${entrypoint}: ${cancel} while pending fences late ${reject?'rejection':'job reply'} and all speech`,async()=>{
        const trace=await turnDeadlineAudit({entrypoint,reject,cancel});
        assert.equal(trace.beforeLate.deliveryTime,100);
        assert.equal(trace.beforeLate.providerSettled,false);
        assert.equal(trace.beforeLate.aborted,true);
        assert.equal(trace.events.length,1);
        assert.equal(trace.events[0].payload.error.code,'MODEL_FAILURE');
        assert.deepEqual(trace.actions.map(a=>a.kind),cancel==='stop'?['llm.complete','mc.stop']:['llm.complete']);
        assert.deepEqual(trace.actions,trace.beforeLate.actions);
        assert.deepEqual(trace.events,trace.beforeLate.events);
        assert.equal(trace.calls.length,1);
        assert.equal(trace.providerSettled,true);
        assert.equal(trace.timers,0);
        assert.equal(trace.job,null);
        assert.equal(trace.pending,null);
      });
    }
  }
  test(`${entrypoint}: fast recorded control retains grounded work, not a vacuous refusal`,async()=>{
    const trace=await turnDeadlineAudit({entrypoint,recording:{...stalledTurn,delayMs:25}});
    assert.equal(trace.deliveryTime,25);
    assert.equal(trace.events.length,1);
    assert.ok(trace.events[0].payload.reply);
    assert.equal(trace.calls.length,1);
    assert.deepEqual(trace.actions.map(a=>a.kind),entrypoint==='instructions'?['llm.complete','mc.goto']:['llm.complete','mc.goto','mc.reply']);
    assert.deepEqual(trace.actions.find(a=>a.kind==='mc.goto').payload,{x:1,y:64,z:1,r:1});
    assert.deepEqual(trace.job.params,{from:{x:1,y:64,z:1},to:{x:4,y:64,z:1},block:'minecraft:stone'});
    assert.equal(trace.pending,null);
    assert.equal(trace.timers,0);
  });
}

test('deadline configuration is exercised rather than a hard-coded audit timeout',async()=>{
  const trace=await turnDeadlineAudit({deadlineMs:2_500});
  assert.equal(trace.deliveryTime,2_500);
  assert.equal(trace.beforeLate.providerSettled,false);
  assert.equal(trace.events.length,1);
  assert.equal(trace.calls.length,1);
});
