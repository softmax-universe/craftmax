import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { modelFiles, adapterURL, preflight, probePaper, probeVoice } from '../preflight.mjs';
import { Sidecar } from '../sidecar.mjs';

const models = { AIDE_SPEAKER_MODEL_CONFIG: '/private/speaker.json', AIDE_BUILDER_MODEL_CONFIG: '/private/builder.json' };
const read = () => '{}'; // An explicit file bypasses the lease in v4; no model is run here.
function clock() {
  let fire, delay, cleared = 0;
  return { setTimer(fn, ms) { fire = fn; delay = ms; return 7; }, clearTimer(id) { if (id === 7) cleared++; },
    fire: () => fire(), get delay() { return delay; }, get cleared() { return cleared; } };
}
test('both explicit model files must parse before any network probe', async () => {
  for (const key of Object.keys(models)) {
    let calls = 0;
    await assert.rejects(preflight({ ...models, [key]: undefined }, { read, paper: () => calls++, voice: () => calls++ }), /requires explicit.*refusing local \/inference fallback/);
    assert.equal(calls, 0);
  }
  for (const value of ['not JSON secret-value', 'null', '[]']) {
    assert.throws(() => modelFiles(models, () => value), error => !error.message.includes('secret-value') && /model config/.test(error.message));
  }
  assert.throws(() => modelFiles(models, () => { throw Error('secret-value'); }), /missing, unreadable or invalid JSON/);
  assert.deepEqual(modelFiles(models, read), models);
});
test('preflight gates voice on Paper success and retains a nonfatal diagnostic', async () => {
  const calls = [];
  const result = await preflight(models, { read, paper: url => calls.push(url.href), voice: () => 'Voice unavailable: OpenAI credits exhausted' });
  assert.deepEqual(calls, ['ws://127.0.0.1:25680/']);
  assert.equal(result.voiceDiagnostic, 'Voice unavailable: OpenAI credits exhausted');
  await assert.rejects(preflight(models, { read, paper: () => { throw Error('offline'); }, voice: () => assert.fail('voice called while Paper offline') }), /offline/);
});
test('voice startup diagnostics remain in the UI snapshot with billing guidance, not a Paper error', () => {
  const sidecar = new Sidecar();
  const message = 'Voice unavailable: OpenAI credits exhausted';
  sidecar.error({ message });
  const diagnostic = sidecar.snapshot().errors[0].data;
  assert.equal(diagnostic.message, message);
  assert.match(diagnostic.hint, /OpenAI billing\/credits/);
  assert.doesNotMatch(diagnostic.hint, /Paper/);
  assert.match(diagnostic.hint, /Text and direct controls remain available/);
  sidecar.close();
});
test('adapter endpoint rejects credentials/invalid protocols and supports IPv6 TLS', () => {
  for (const ADAPTER_URL of ['http://localhost', 'ws://user:secret@localhost', 'ws://localhost/?token=secret', 'ws://example.org', 'invalid']) {
    assert.throws(() => adapterURL({ ADAPTER_URL }), /^Error: Invalid ADAPTER_URL$/);
  }
  assert.equal(adapterURL({ ADAPTER_PORT: '3456' }).port, '3456');
  assert.equal(adapterURL({ ADAPTER_URL: 'wss://[::1]/adapter' }).protocol, 'wss:');
});
test('Paper probe uses 500ms, destroys socket and clears timer on connect/error/close/timeout', async () => {
  for (const outcome of ['connect', 'error', 'close', 'timeout']) {
    const timer = clock(), socket = new EventEmitter(); let destroyed = 0, options;
    socket.destroy = () => { destroyed++; socket.emit('close'); };
    const promise = probePaper(new URL('ws://localhost:25680'), { ...timer, dial: value => { options = value; return socket; } });
    const settled = outcome === 'connect' ? promise : assert.rejects(promise, /Paper WebSocket endpoint unreachable/);
    assert.equal(timer.delay, 500);
    if (outcome === 'timeout') timer.fire(); else socket.emit(outcome);
    await settled;
    assert.equal(destroyed, 1); assert.equal(timer.cleared, 1);
    assert.deepEqual(options, { host: 'localhost', port: 25680, tls: false });
    socket.emit('error', Error('late error')); // No unhandled error or double settlement.
  }
  const timer = clock(), socket = new EventEmitter(); socket.destroy = () => {};
  const promise = probePaper(new URL('wss://[::1]/adapter'), { ...timer, dial: options => {
    assert.deepEqual(options, { host: '::1', port: 443, tls: true }); return socket;
  } });
  socket.emit('connect'); assert.equal(timer.cleared, 0); // TLS must finish, not just TCP.
  socket.emit('secureConnect'); await promise; assert.equal(timer.cleared, 1);
  await assert.rejects(probePaper(new URL('ws://localhost'), { ...clock(), dial: () => { throw Error('secret'); } }), /Paper WebSocket endpoint unreachable/);
});
test('voice absent means no transport/timer and healthy auth uses only fixed OpenAI model lookup', async () => {
  assert.equal(await probeVoice({}, { fetch: () => assert.fail('unexpected network'), setTimer: () => assert.fail('unexpected timer') }), null);
  const timer = clock(); let signal;
  const result = await probeVoice({ OPENAI_API_KEY: 'fixture-private-key' }, { ...timer, fetch: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/models/gpt-realtime');
    assert.equal(options.redirect, 'error'); assert.equal(options.headers.Authorization, 'Bearer fixture-private-key');
    signal = options.signal; return new Response('{}');
  } });
  assert.equal(result, null); assert.equal(signal.aborted, true); assert.equal(timer.cleared, 1);
});
test('voice 401, quota/rate 429, malformed/oversized errors are safe nonfatal diagnostics', async () => {
  for (const [status, body, expected] of [
    [401, 'credential=fixture-private-key', 'Voice unavailable: OpenAI authentication failed (401)'],
    [429, JSON.stringify({ error: { code: 'insufficient_quota', message: 'fixture-private-key' } }), 'Voice unavailable: OpenAI credits exhausted'],
    [429, JSON.stringify({ error: { type: 'insufficient_credits' } }), 'Voice unavailable: OpenAI credits exhausted'],
    [429, '{"error":{"code":"rate_limit_exceeded"}}', 'Voice unavailable: OpenAI rate limited (429)'],
    [429, 'not JSON fixture-private-key', 'Voice unavailable: OpenAI rate limited (429)'],
    [429, 'x'.repeat(8193), 'Voice unavailable: OpenAI rate limited (429)'],
    [403, 'fixture-private-key', 'Voice unavailable: OpenAI access check failed'],
  ]) {
    const timer = clock();
    assert.equal(await probeVoice({ OPENAI_API_KEY: 'fixture-private-key' }, { ...timer, fetch: async () => new Response(body, { status }) }), expected);
    assert.equal(timer.cleared, 1);
  }
});
test('voice timeout and thrown transport errors do not abort text launch or leak values', async () => {
  const timer = clock(); let signal;
  const promise = probeVoice({ OPENAI_API_KEY: 'fixture-private-key' }, { ...timer, fetch: (_url, options) => { signal = options.signal; return new Promise(() => {}); } });
  assert.equal(timer.delay, 1500); timer.fire();
  assert.equal(await promise, 'Voice unavailable: OpenAI access check could not complete');
  assert.equal(signal.aborted, true); assert.equal(timer.cleared, 1);
  assert.equal(await probeVoice({ OPENAI_API_KEY: 'fixture-private-key' }, { ...clock(), fetch: () => { throw Error('fixture-private-key'); } }), 'Voice unavailable: OpenAI access check could not complete');
});
