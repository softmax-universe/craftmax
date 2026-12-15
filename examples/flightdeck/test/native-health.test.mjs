import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticatedProbeCache, dependencyHealth } from '../native-model-port.mjs';
import { nativeModelPortFromConfig } from '../native-model-port.mjs';
import { terminal, failureTerminal, terminalLedger } from '../native-watchdog.mjs';

test('terminal projection never replays stale busy or selection fields', () => {
  const events = [];
  const sidecar = { view: { status: { busy: true, body: 'h_old' } },
    emit(type, data) { events.push({ type, data }); }, error() {} };
  terminalLedger(sidecar)('h_new', 'turn', terminal('no_progress'));
  assert.deepEqual(events.find(e => e.type === 'state.update').data.status, {
    last_terminal: events.find(e => e.type === 'turn.terminal').data,
  });
});

test('authenticated cache expires success and failure at exact TTL, invalidates, and rejects clock regression', async () => {
  let now = 0, calls = 0, result = 'authenticated';
  const cache = authenticatedProbeCache({ clock: () => now });
  const probe = async () => { calls++; return result; };
  assert.equal(await cache.observe('route:revision1', probe), 'authenticated');
  now = 4999; result = 'credential_rejected';
  assert.equal(await cache.observe('route:revision1', probe), 'authenticated');
  assert.equal(calls, 1);
  now = 5000;
  assert.equal(await cache.observe('route:revision1', probe), 'credential_rejected');
  now = 10000; result = 'authenticated';
  assert.equal(await cache.observe('route:revision1', probe), 'authenticated');
  await cache.observe('route:revision2', probe);
  assert.equal(calls, 4);
  cache.invalidate(); await cache.observe('route:revision2', probe);
  now--;
  await cache.observe('route:revision2', probe);
  assert.equal(calls, 6);
});

test('health is degraded for every missing dependency or unchecked inference', () => {
  const deps = { fabric_adapter: 'ready', helper: 'ready', companion: 'ready' };
  for (const key of Object.keys(deps)) assert.equal(dependencyHealth({ ...deps, [key]: 'missing' }, 'openai', 'authenticated').status, 'degraded');
  assert.equal(dependencyHealth(deps, 'openai').inference_status, 'unchecked');
  assert.equal(dependencyHealth(deps, 'openai').status, 'degraded');
});

test('cheap native probe authenticates with actual selected model and never exposes response bodies', async () => {
  const calls = []; let status = 401;
  const port = await nativeModelPortFromConfig({ env: { LLM_MODEL: 'gpt-5.4', OPENAI_API_KEY: 'fixture-private-key' },
    fetchImpl: async (url, options) => { calls.push({ url, options }); return new Response('private provider body', { status }); } });
  assert.equal(await port.probe(), 'credential_rejected');
  assert.equal(calls[0].options.headers.authorization, 'Bearer fixture-private-key');
  assert.equal(JSON.parse(calls[0].options.body).max_completion_tokens, 1);
  status = 200; assert.equal(await port.probe(), 'authenticated');
  const reply = await port.dispatch({ kind: 'llm.complete', correlation_id: 'one',
    payload: { purpose: 'native-minecraft-plan', prompt: 'test', schema: { type: 'object', properties: {} } } });
  assert.equal(reply.payload.error.code, 'MODEL_HTTP');
  assert.doesNotMatch(JSON.stringify(reply), /private/);
});

test('generic adapter failures never blame inference; terminal routes are closed public labels', () => {
  assert.deepEqual(failureTerminal({ code: 'unauthenticated' }), { reason: 'no_progress', provider_route: null });
  assert.deepEqual(terminal('credential_rejected', 'https://secret.example/key'), { reason: 'credential_rejected', provider_route: null });
});
