import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {OwnerLimitedRuntime} from '../../minds/limits/index.js';
import {createModelPort, recordedBackend} from '../../minds/model-port/index.js';
import {body, owner, context, heard, cases} from '../instructions/cases.mjs';

const status = cases.find(c => c.reply.type === 'answer' && c.reply.topic === 'status');
const config = {instructionsPerMinute: 4, modelCallsPerHour: 5, modelCallsPerDay: 6};
const runtime = () => {
  const r = new OwnerLimitedRuntime({config, metricsKey: 'limits-eval-not-production-key'});
  r.register(body, owner, context); r.register('quiet-body', 'quiet-owner', context); return r;
};
const line = (id, quiet = false) => {
  const e = heard(id, status.line, status.extra);
  if (quiet) {e.body = 'quiet-body'; e.payload.player = 'quiet-owner';} return e;
};
const p95 = samples => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1];

/** Wall-clock host test with a controlled 20ms recorded-model service delay.
 * This isolates admission/scheduling interference, not a production model SLO. */
export async function run({samples = 100} = {}) {
  const port = createModelPort({backend: recordedBackend({directory: new URL('../instructions/recordings/', import.meta.url)})});
  const burst = runtime(); let modelRequests = 0, limitReplies = 0;
  for (let i = 0; i < 100; i++) {
    const now = i * 600, out = burst.step(line(`burst-${i}`), now);
    for (const action of out.actions) {
      if (action.kind === 'mc.reply') limitReplies++;
      if (action.kind === 'llm.complete') {
        modelRequests++;
        burst.step({...await port.dispatch(action), body: action.body}, now);
      }
    }
  }
  assert.ok(modelRequests <= config.modelCallsPerHour); assert.ok(limitReplies <= 2);
  const baseline = [], flooded = [];
  async function sample(flood, index) {
    const r = runtime();
    // Exhaust noisy owner's bucket before measuring. Its model completion may
    // remain outstanding: quiet owner must not wait for that owner's response.
    for (let i = 0; i < 4; i++) r.step(line(`exhaust-${i}`), 0);
    const floodDenied = phase => { for (let i = 0; i < 100; i++) {
      const denied = r.step(line(`flood-${phase}-${i}`), 0);
      assert.equal(denied.actions.filter(a => a.kind === 'llm.complete').length, 0);
    }};
    const start = performance.now();
    // Include a queued burst BEFORE quiet admission in the measured latency,
    // then another during service; do not hide admission cost behind the timer.
    if (flood) floodDenied('before');
    const out = r.step(line(`quiet-${index}`, true), 0);
    assert.equal(out.actions.length, 1); assert.equal(out.actions[0].kind, 'llm.complete');
    const request = out.actions[0];
    const completion = Promise.all([port.dispatch(request), delay(20)]);
    if (flood) floodDenied('during');
    const [response] = await completion;
    const reply = r.step({...response, body: 'quiet-body'}, 20);
    assert.equal(reply.actions.filter(a => a.kind === 'mc.reply').length, 1);
    assert.equal(r.memory('quiet-body').outcome.type, 'answer');
    return performance.now() - start;
  }
  // Warm both paths; alternate ordering to reduce warmup/drift bias.
  for (let i = 0; i < 10; i++) await sample(i % 2, `warm-${i}`);
  for (let i = 0; i < samples; i++) {
    if (i % 2) {flooded.push(await sample(true, i)); baseline.push(await sample(false, i));}
    else {baseline.push(await sample(false, i)); flooded.push(await sample(true, i));}
  }
  const baselineP95Ms = p95(baseline), floodedP95Ms = p95(flooded);
  const ratio = floodedP95Ms / baselineP95Ms;
  assert.ok(ratio <= 1.10, `quiet-owner p95 ratio ${ratio} exceeds 1.10`);
  return {fixture: 'recorded model port; controlled 20ms service; real wall-clock host admission',
    burst: {instructions: 100, modelRequests, configuredModelBurst: config.modelCallsPerHour, limitReplies},
    isolation: {samplesPerVariant: samples, deniedInstructionsPerFloodedSample: 200,
      baselineP95Ms, floodedP95Ms, ratio, allowedRatio: 1.10}, passed: true};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('T-MIND-limits', JSON.stringify(await run()));
}
