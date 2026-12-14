import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createModelPort, modelPortFromConfig } from '../model-port/index.js';
import { FakeClock, fakeStream } from '../test-support/stream-clock.js';

const action = { kind: 'llm.complete', correlation_id: 'stream-1', payload: {
  purpose: 'test', prompt: 'JSON please', schema: { type: 'object', properties: { ok: { const: true } }, required: ['ok'], additionalProperties: false },
} };
function fixture(options = {}) {
  const clock = new FakeClock(), stream = fakeStream();
  let signal;
  const port = createModelPort({ mode: 'live', clock, inactivityTimeoutMs: 10, maxWallMs: 50,
    backend: { stream(_request, opts) { signal = opts.signal; return stream; } }, ...options });
  return { clock, stream, port, get signal() { return signal; } };
}

for (const type of ['output_text', 'reasoning', 'tool_call_arguments']) {
  test(`slow active ${type} stream succeeds past inactivity deadline`, async () => {
    const f = fixture();
    const pending = f.port.dispatch(action);
    for (let i = 0; i < 4; i++) {
      await f.clock.advance(8);
      f.stream.push({ type, text: type === 'reasoning' ? 'thinking' : ['{', '"ok"', ':true', '}'][i] });
    }
    if (type === 'reasoning') f.stream.push({ type: 'output_text', text: '{"ok":true}' });
    f.stream.end();
    assert.deepEqual((await pending).payload, { reply: { ok: true } });
    assert.equal(f.clock.now(), 32);
    assert.equal(f.clock.timers.size, 0);
    assert.equal(f.stream.returned, 1);
  });
}

for (const type of ['keepalive', 'usage', 'role', 'output_text']) {
  test(`empty/metadata ${type} chunks do not refresh silent deadline`, async () => {
    const f = fixture();
    const pending = f.port.dispatch(action);
    await f.clock.advance(7);
    f.stream.push({ type, text: type === 'output_text' ? '' : 'not a token' });
    await f.clock.advance(3);
    assert.deepEqual((await pending).payload.error, { code: 'model_inactivity_timeout', message: 'Model stream made no token progress', retryable: true });
    assert.equal(f.signal.aborted, true);
    assert.equal(f.stream.returned, 1);
    assert.equal(f.clock.timers.size, 0);
  });
}

test('inactivity starts at last token, not call start', async () => {
  const f = fixture(); const pending = f.port.dispatch(action);
  await f.clock.advance(9);
  f.stream.push({ type: 'reasoning', text: 'progress' });
  await f.clock.advance(9);
  let settled = false; pending.then(() => { settled = true; });
  await f.clock.flush(); assert.equal(settled, false);
  await f.clock.advance(1);
  assert.equal((await pending).payload.error.code, 'model_inactivity_timeout');
});

test('hard wall caps nonstop tokens, discards even valid partial JSON and records nothing', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'model-stream-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const f = fixture({ record: true, directory, maxWallMs: 25 });
  const pending = f.port.dispatch(action);
  await f.clock.flush();
  f.stream.push({ type: 'output_text', text: '{"ok":true}' });
  for (let i = 0; i < 3; i++) { await f.clock.advance(8); f.stream.push({ type: 'reasoning', text: 'more' }); }
  await f.clock.advance(1);
  const event = await pending;
  assert.equal(event.payload.error.code, 'model_max_wall_timeout');
  assert.equal(Object.hasOwn(event.payload, 'reply'), false);
  assert.deepEqual(await readdir(directory), []);
  assert.equal(f.signal.aborted, true);
  assert.equal(f.clock.timers.size, 0);
});

test('stream acquisition stall is bounded and late iterator is retired', async () => {
  const clock = new FakeClock(); let signal, acquire;
  const stream = fakeStream();
  const port = createModelPort({ mode: 'live', clock, inactivityTimeoutMs: 10, maxWallMs: 50,
    backend: { stream(_r, o) { signal = o.signal; return new Promise(resolve => { acquire = resolve; }); } } });
  const pending = port.dispatch(action);
  await clock.advance(10);
  assert.equal((await pending).payload.error.code, 'model_inactivity_timeout');
  assert.equal(signal.aborted, true);
  assert.equal(clock.timers.size, 0);
  acquire(stream); await clock.flush();
  assert.equal(stream.returned, 1);
});

test('complete-only live adapters are wall-bounded, pre-cancelled calls never start', async () => {
  const clock = new FakeClock(); let calls = 0, signal;
  const port = createModelPort({ mode: 'live', clock, inactivityTimeoutMs: 10, maxWallMs: 5,
    backend: { complete(_r, o) { calls++; signal = o.signal; return new Promise(() => {}); } } });
  const controller = new AbortController(); controller.abort();
  assert.equal((await port.dispatch(action, { signal: controller.signal })).payload.error.code, 'MODEL_FAILURE');
  assert.equal(calls, 0);
  const pending = port.dispatch(action);
  await clock.advance(5);
  assert.equal((await pending).payload.error.code, 'model_max_wall_timeout');
  assert.equal(signal.aborted, true);
  assert.equal(clock.timers.size, 0);
});

test('cancellation retires the stream; failures and bad JSON never expose partial data', async () => {
  const f = fixture(), controller = new AbortController();
  const pending = f.port.dispatch(action, { signal: controller.signal });
  await f.clock.flush(); controller.abort();
  assert.equal((await pending).payload.error.code, 'MODEL_FAILURE');
  assert.equal(f.signal.aborted, true);
  assert.equal(f.clock.timers.size, 0);
  for (const text of ['private malformed prose', '{"ok":false}', '{"ok":true,"extra":1}']) {
    const f = fixture(); const result = f.port.dispatch(action);
    f.stream.push({ type: 'output_text', text }); f.stream.end();
    assert.equal(Object.hasOwn((await result).payload, 'reply'), false);
    assert.equal(f.clock.timers.size, 0);
  }
});

test('backend timeout codes cannot inject raw messages into diagnostics', async () => {
  const port = createModelPort({mode:'live',backend:{complete(){
    throw Object.assign(new Error('private bearer owner prompt'), {code:'model_inactivity_timeout'});
  }}});
  const result = await port.dispatch(action);
  assert.deepEqual(result.payload.error, {code:'model_inactivity_timeout',message:'Model stream made no token progress',retryable:true});
  assert.equal(JSON.stringify(result).includes('private'), false);
});

test('host config passes limits and accepts stream-only adapters; limits cannot be unbounded', async () => {
  const clock = new FakeClock();
  const port = await modelPortFromConfig({ env: {}, config: { backend: 'live', clock, inactivityTimeoutMs: 4, maxWallMs: 10 }, adapter: { stream: () => fakeStream() } });
  const pending = port.dispatch(action); await clock.advance(4);
  assert.equal((await pending).payload.error.code, 'model_inactivity_timeout');
  for (const opts of [{ inactivityTimeoutMs: 0 }, { inactivityTimeoutMs: 120_001 }, { maxWallMs: Infinity }, { maxWallMs: 3_600_001 }, { clock: {} }]) {
    assert.throws(() => createModelPort(opts), /Invalid/);
  }
});
