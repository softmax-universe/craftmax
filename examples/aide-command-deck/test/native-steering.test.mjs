// Pure Node transport tests: fake committed host, not Wasm/live-model/Paper proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { until } from '../../../connector/test/endpoint.mjs';
import { COGLET_REVISION } from '../coglet-host.mjs';
import { nativeDeck } from '../native-deck.mjs';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';

const corr = '1'.repeat(32), requestId = '2'.repeat(32), actionId = '3'.repeat(32);
const stateWire = x => JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data: { x } } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const outcome = { id: 'wire-1', source: 'adapter', result: { status: 'done', code: 'arrived', evidence: { pos: { x: 1.25 } } } };

function fixture(t, { dispatch, act, handle, initiallyOnline = true } = {}) {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  const calls = [], events = [], outputs = [], modelCalls = [], actionResults = [];
  let emit, closed = false;
  connector.act = async (op, body, args, options) => {
    const call = { op, body, args, options }; calls.push(call);
    if (act) return act(call, connector);
    const final = options.admit();
    assert.equal(typeof final === 'function' ? final() : final, true);
    return structuredClone(outcome);
  };
  const output = (type, args, guest = 'product') => emit({ type, guest, record_hash: 'a'.repeat(64),
    action: { id: actionId, correlation_id: corr, args } });
  const model = (prompt = 'native prompt') => emit({ type: 'llm.complete', guest: 'product', record_hash: 'b'.repeat(64),
    request: { id: requestId, model: 'minecraft-planner', correlation_id: corr, input: { prompt } } });
  const host = { boot: async () => ({ state: 'ready' }), close: () => { closed = true; }, trace: () => structuredClone(events),
    event: async (guest, event) => {
      events.push({ guest, ...event });
      if (handle) return handle({ guest, event, model, output });
      if (event.kind === 'user.request') model();
      if (event.kind === 'model.result') {
        const decision = JSON.parse(event.payload.decision_json);
        if (decision.action) output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
        else output('face.say', { text: decision.reply });
      }
      if (event.kind === 'body.receipt') model();
      if (guest === 'face') output('speech.speak_chunk', event.payload, 'face');
    } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: async (message, options) => {
      modelCalls.push({ message, options });
      const reply = dispatch ? await dispatch(message, options, modelCalls.length) : modelCalls.length === 1
        ? { reply: '', action: { skill: 'come', args_json: '{}' } } : { reply: 'I arrived.', action: null };
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } }, onOutput: o => outputs.push(o), onAction: (type, data) => { if (type === 'action.result') actionResults.push(data); }, createHost: options => { emit = options.onOutput; return host; } });
  const notify = (method, data, from = 'paper') => connector.emit('notification', {
    server: from, message: { method, params: { body: 'h_pip', data } },
  });
  notify('body.appeared', { owner: { player: 'p_owner', online: initiallyOnline } });
  t.after(() => product.close());
  return { product, connector, calls, events, outputs, modelCalls, actionResults, notify, isClosed: () => closed };
}

test('steering aborts a held model and pumps the replacement draft without waiting for old inference', async t => {
  const entered = deferred(), old = deferred();
  let draft = 0;
  const f = fixture(t, {
    handle({ event, model }) {
      if (event.kind === 'user.request' || event.kind === 'user.steer') model();
    },
    async dispatch() {
      if (++draft === 1) { entered.resolve(); return old.promise; }
      return { action: null };
    },
  });
  const turn = f.product.chat('Build', { correlation_id: corr });
  await entered.promise;
  await f.product.steer('Bigger park');
  await turn;
  assert.equal(draft, 2);
  assert.equal(f.events.filter(e => e.kind === 'model.result').length, 1);
  old.resolve({ action: { skill: 'come', args_json: '{}' } });
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 0);
});

for (const op of ['mc.fill_area' , 'mc.follow']) test(`steering commits while ${op} is in flight and stops long follow`, async t => {
  const entered = deferred(), release = deferred();
  let steerCount = 0;
  const f = fixture(t, {
    async handle({ event, output, model }) {
      if (event.kind === 'user.request') output('minecraft.act', { op, args_json: op === 'mc.follow' ? '{"seconds":60}' : '{}' });
      if (event.kind === 'user.steer') steerCount++;
      if (event.kind === 'body.receipt') model('{"owner_request":"adjusted park"}');
    },
    async act(call) {
      if (call.op === op) { entered.resolve(); return release.promise; }
      assert.equal(call.op, 'mc.stop');
      assert.equal(call.options.safetyStop, true);
      assert.equal(call.options.admit()(), true);
      release.resolve({ source: 'adapter', result: { status: 'cancelled' } });
      return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
    },
    dispatch: () => ({ action: null }),
  });
  const turn = f.product.chat('Build park', { correlation_id: corr });
  await entered.promise;
  await f.product.steer('Make it five times larger', { ownerSnapshotJson: '{"x":1.25}' });
  assert.equal(steerCount, 1, 'guest steering does not wait for the active adapter receipt');
  assert.deepEqual(f.calls.map(c => c.op), op === 'mc.follow' ? [op, 'mc.stop'] : [op]);
  if (op !== 'mc.follow') release.resolve(outcome);
  await turn;
  const steer = f.events.find(e => e.kind === 'user.steer');
  assert.equal(steer.payload.text, 'Make it five times larger');
  assert.equal(steer.payload.owner_snapshot_json, '{"x":1.25}');
  assert.ok(f.events.indexOf(steer) < f.events.findIndex(e => e.kind === 'body.receipt'));
});

for (const mode of ['reply', 'rapid']) test(`steering fences obsolete ${mode} outputs from a held guest commit`, async t => {
  const entered = deferred(), release = deferred();
  const prompts = [];
  let steers = 0;
  const f = fixture(t, {
    async handle({ event, model, output }) {
      if (event.kind === 'user.request') model('initial');
      if (mode === 'reply' && event.kind === 'model.result' && !steers) {
        entered.resolve(); await release.promise;
        output('face.say', { text: 'Obsolete reply' });
      }
      if (event.kind === 'user.steer') {
        const n = ++steers;
        if (mode === 'rapid' && n === 1) { entered.resolve(); await release.promise; }
        model(event.payload.text);
      }
      if (event.guest === 'face') output('speech.speak_chunk', event.payload, 'face');
    },
    async dispatch(message) {
      prompts.push(message.payload.prompt);
      if (mode === 'rapid' && prompts.length === 1) return new Promise(() => {});
      return { action: null };
    },
  });
  const turn = f.product.chat('Build', { correlation_id: corr });
  if (mode === 'rapid') { await until(() => prompts.length === 1); f.product.steer('first'); }
  await entered.promise;
  const latest = f.product.steer('latest');
  release.resolve();
  await latest; await turn;
  assert.deepEqual(prompts, ['initial', 'latest']);
  assert.equal(f.outputs.filter(o => o.type === 'speech.speak_chunk').length, 0);
});
