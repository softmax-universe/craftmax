import test from 'node:test';
import assert from 'node:assert/strict';
import { percentile95, assess } from '../../examples/aide-fast-loop/report.mjs';
import { localPolicyRelay } from '../../examples/aide-fast-loop/relay.mjs';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge } from '../../connector/aide2.mjs';
import { endpoint, until, bodyId } from '../../connector/test/endpoint.mjs';

function proof() {
  return { samples: ['mc_follow', 'mc_stop', 'mc_dig'].flatMap(name =>
    Array.from({ length: 20 }, () => ({ name, confirmed: true, latencyMs: 99 }))),
    idle: { durationMs: 300_000, disconnects: 0, registrationChanges: 0, registrations: 0, actions: 0, pongs: 30 },
    errors: [], modelCalls: 0, builderWakes: 0 };
}

test('nearest-rank p95 is per-operation and never drops invalid or slow samples', () => {
  assert.equal(percentile95([20, 10, 30]), 30);
  assert.equal(percentile95(Array.from({ length: 20 }, (_, i) => i + 1)), 19);
  for (const values of [[], [NaN], [-1], [Infinity]]) assert.throws(() => percentile95(values));
  assert.equal(assess(proof()).passed, true);
  const r = proof();
  r.samples[18].latencyMs = 1000; r.samples[19].latencyMs = 2000;
  assert.equal(assess(r).passed, false, '1000ms is not below one second');
});

test('smoke, refusal, incomplete sample sets and idle flaps fail closed', () => {
  const changes = [
    r => { r.idle.durationMs = 299_999; },
    r => { r.idle.durationMs = NaN; },
    r => { r.idle.pongs = 0; },
    r => { delete r.idle.pongs; },
    r => { r.idle.disconnects++; },
    r => { r.idle.registrationChanges++; },
    r => { r.idle.registrations++; },
    r => { r.idle.actions++; },
    r => { r.samples.pop(); },
    r => { r.samples[0].confirmed = false; },
    r => { r.samples[0].latencyMs = NaN; },
    r => { r.builderWakes++; },
    r => { r.modelCalls++; },
    r => { r.errors.push('transport failure'); },
  ];
  for (const change of changes) { const r = proof(); change(r); assert.equal(assess(r).passed, false, String(change)); }
});

test('local relay uses real bridge pull/subscribe/act and observes forbidden builder calls', { timeout: 15_000 }, async t => {
  const e = await endpoint(t);
  const relay = await localPolicyRelay();
  const c = new Connector({ servers: [e.config], minIntervalMs: 1 });
  const b = new Aide2Bridge({ connector: c, platformURL: relay.platformURL, workspaceId: relay.workspaceId, token: relay.token });
  const controller = new AbortController();
  t.after(async () => { controller.abort(); b.stop(); await relay.close(); });
  b.start();
  await until(() => b.ready && b.bodies.size === 1 && !b.registering);
  assert.equal((await relay.io.call({ command: 'pull', name: 'mc_bodies', args: {} })).bodies[0].body, bodyId(1));
  const readings = [], messages = [];
  const streams = [relay.io.stream({ command: 'subscribe', name: 'mc_state', interval_ms: 50 }, x => readings.push(x), controller.signal),
    relay.io.stream({ command: 'listen' }, x => messages.push(x), controller.signal)];
  await until(() => readings.length);
  const result = await relay.io.call({ command: 'act', name: 'mc_stop', args: { body: bodyId(1) } });
  assert.equal(result.source, 'adapter'); assert.equal(result.result.code, 'stopped');
  assert.equal(relay.actions.length, 1); assert.equal(e.applications.length, 1);
  // Simulate adapter chat ingress only; no direct policy call substitutes for this WebSocket hop.
  b.ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'test-chat', method: 'chat.send', params: { text: 'stop' } }));
  await until(() => messages.length === 1);
  assert.equal(messages[0].text, 'stop');
  await relay.io.call({ command: 'pass', id: messages[0].id, text: 'receipt' });
  assert.equal(relay.passes.get(messages[0].id), 'receipt');
  assert.equal(relay.stats.registrationChanges, 0);
  assert.equal(relay.stats.modelCalls, 0);
  await assert.rejects(relay.io.call({ command: 'prompt', agent: 'builder' }), /forbidden/);
  assert.equal(relay.stats.builderWakes, 1); assert.equal(relay.stats.modelCalls, 1);
  controller.abort(); await Promise.all(streams);
});
