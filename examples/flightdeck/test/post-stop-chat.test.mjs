// Offline HTTP composition: real Deck/PCM/Stop paths, injected model and adapter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { createSidecarHandler } from '../sidecar.mjs';

const tick = () => new Promise(setImmediate);
async function until(check) {
  const start = performance.now();
  while (!check()) { assert.ok(performance.now() - start < 1500, 'condition timed out'); await tick(); }
}
async function fixture(t, { stallReply = false, stallAdmission = false, speechTurn = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'post-stop-'));
  const connector = new EventEmitter(), requests = [], errors = [], shown = [], calls = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  let release, stalledOptions;
  connector.act = async (op, body, args, options) => {
    calls.push(op);
    if (op === 'mc.reply' && stallReply) {
      stalledOptions = options;
      return new Promise(resolve => { release = () => resolve({ source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: args.text } } }); });
    }
    assert.equal(options.dispatchSignal?.aborted, false);
    assert.equal(options.admit()(), true);
    return { source: 'adapter', result: { status: 'done', code: op === 'mc.stop' ? 'stopped' : 'shown', evidence: { shown: args.text } } };
  };
  const sidecar = { thread: 'post-stop', view: {}, emit() {}, projectPresence() {},
    snapshot: () => ({ chat: [] }), shown: value => shown.push(value), error: e => errors.push(e.message) };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, sidecar,
    body: 'h_pip', owner: 'p_owner', faceReplyTimeoutMs: 100,
    modelPort: { dispatch: async m => {
      if (m.payload.purpose === 'native-minecraft-plan') return new Promise(() => {}); // Deliberately ignores abort.
      const text = JSON.parse(m.payload.prompt).request.intent;
      return { kind: 'llm.reply', payload: { reply: { face_reply: {kind:'ack',text:'On my way.'}, route_slow: { mode: 'start', intent: text,context_hint:'' } } } };
    } },
    createHost: options => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(guest, event) {
        if (event.kind !== 'user.request') return;
        requests.push(event);
        if (event.payload.intent.startsWith('busy build')) {
          if (speechTurn) options.onOutput({ type: 'speech.speak_chunk', guest: 'face', action: {
            id: 'b'.repeat(32), correlation_id: event.correlation_id, args: { text: 'Building.' } } });
          else options.onOutput({ type: 'llm.complete', guest: 'product', request: {
            id: 'a'.repeat(32), model: 'minecraft-planner', input: { prompt: '{}' } } });
        }
      } }),
  });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body: 'h_pip', data: { name: 'Pip', owner: { player: 'p_owner', online: true } } } } });
  let handler, origin, admissions = 0;
  const server = createServer((req, res) => { handler(req, res).catch(e => res.destroy(e)); });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  origin = `http://127.0.0.1:${server.address().port}`;
  handler = createSidecarHandler(sidecar, { origin, ...deck.controls,
    captureVoiceChat: stallAdmission ? () => async () => ++admissions === 1 ? new Promise(() => {}) : { accepted: true } : deck.controls.captureVoiceChat,
    voice: { transcribe: async () => 'come here', admissionTimeoutMs: 150 } });
  t.after(async () => { release?.(); server.closeAllConnections(); server.close(); await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  async function post(path, body, pcm = false) {
    const start = performance.now();
    const response = await fetch(origin + path, { method: 'POST', signal: AbortSignal.timeout(2500),
      headers: { origin, 'content-type': pcm ? 'application/x-ndjson' : 'application/json', ...(pcm ? { 'x-craftmax-voice-turn': 'c'.repeat(32) } : {}) },
      body: pcm ? '{"type":"pcm","audio":"AAA="}\n{"type":"commit"}\n' : JSON.stringify(body) });
    const text = await response.text(); // Headers alone do not prove PCM admission finished.
    assert.equal(response.status, 200, text);
    assert.ok(performance.now() - start < 2500);
    return pcm ? text.trim().split('\n').map(JSON.parse) : JSON.parse(text);
  }
  return { deck, post, requests, errors, shown, calls, release: () => release?.(),
    stalledOptions: () => stalledOptions };
}

for (const speechTurn of [false, true]) {
  test(`Stop interrupts busy ${speechTurn ? 'Face' : 'model'} turn; immediate chat and PCM finish under 3s`, { timeout: 5000 }, async t => {
    const f = await fixture(t, { speechTurn, stallReply: speechTurn });
    await f.post('/api/chat', { text: 'busy build' });
    await until(() => speechTurn ? f.stalledOptions() : f.deck.products.get('h_pip').abort);
    const product = f.deck.products.get('h_pip'), oldDispatch = product.dispatchAbort;
    assert.equal((await f.post('/api/cancel', {})).paused, true);
    assert.equal(oldDispatch.signal.aborted, true);
    const stoppedFace = f.stalledOptions();
    assert.notEqual(product.dispatchAbort, oldDispatch);
    assert.equal(product.dispatchAbort.signal.aborted, false);
    assert.equal(product.turnBusy, false);
    assert.equal((await f.post('/api/chat', { text: 'come here' })).accepted, true);
    assert.equal((await f.post('/api/voice/pcm', null, true)).at(-1).type, 'result');
    await until(() => f.requests.length === 3);
    if (speechTurn) assert.equal(stoppedFace.dispatchSignal.aborted, true);
  });
}

test('stalled concierge reply fails open to Slow and subsequent PCM; late reply cannot project shown', { timeout: 5000 }, async t => {
  const f = await fixture(t, { stallReply: true });
  assert.equal((await f.post('/api/chat', { text: 'come here' })).accepted, true);
  await until(() => f.requests.length === 1);
  // This fake Slow guest emits no completion receipt, so terminal diagnostics
  // report no_progress immediately. Slow admission still precedes Face timeout.
  assert.deepEqual(f.errors, ['Turn ended: no_progress']);
  await until(() => f.errors.some(e => /Face.*timed out/.test(e)));
  assert.match(f.errors.join('\n'), /Face.*timed out/);
  assert.equal(f.stalledOptions().dispatchSignal.aborted, true);
  assert.equal(f.stalledOptions().admit(), false);
  f.release(); await tick();
  assert.deepEqual(f.shown, []);
  assert.equal((await f.post('/api/voice/pcm', null, true)).at(-1).type, 'result');
  await until(() => f.requests.length === 2);
});

test('hung voice admit releases busy after deadline and never replays the uncertain turn', { timeout: 5000 }, async t => {
  const f = await fixture(t, { stallAdmission: true });
  assert.equal((await f.post('/api/voice/pcm', null, true)).at(-1).type, 'error');
  assert.equal((await f.post('/api/voice/pcm', null, true)).at(-1).type, 'result');
});