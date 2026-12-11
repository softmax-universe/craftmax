// Pure Node HTTP/SSE composition tests with injected committed-host transport.
// The separate companion product_smoke runs the actual Wasm policy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run.mjs';
import { createHudSync } from '../hud.mjs';

function hostFactory(capture) {
  return options => ({
    boot: async () => ({ state: 'ready' }), close() {}, trace: () => capture,
    async event(guest, event) {
      capture.push({ guest, ...event });
      if (guest === 'product' && event.kind === 'user.request') {
        options.onOutput({ type: 'llm.complete', guest, request: { id: '2'.repeat(32),
          correlation_id: event.correlation_id, model: 'minecraft-planner', input: { prompt: event.payload.intent } } });
      }
      if (guest === 'product' && event.kind === 'model.result') {
        options.onOutput({ type: 'face.say', guest, action: { id: '3'.repeat(32), correlation_id: event.correlation_id,
          args: { text: JSON.parse(event.payload.decision_json).reply } } });
      }
      if (guest === 'face') options.onOutput({ type: 'speech.speak_chunk', guest,
        action: { id: '4'.repeat(32), correlation_id: event.correlation_id, args: event.payload } });
    },
  });
}

test('native launch: HTTP chat -> model -> Face -> SSE, voice HUD and trace export, without harness env', async t => {
  const start = performance.now(), root = mkdtempSync(join(tmpdir(), 'native-deck-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const adapter = await endpoint(t), body = bodyId(1), capture = [], hudCommands = [];
  adapter.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'done', code: 'shown', note: '', evidence: { shown: m.params.args.text, moderation: 'passed' } } }));
  const original = adapter.announce;
  adapter.announce = (ws, target) => {
    original(ws, target);
    ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: { body: target, seq: ++ws.seq, at: Date.now(),
      data: { pos: { x: 0, y: 64, z: 0 }, hp: 20, inventory: [], near: [], scan: [], entities: [], owner: { player: 'p_19c2b04d', online: true, away_work: 'off' }, task: null } } }));
  };
  const token = join(root, 'adapter-token'); writeFileSync(token, adapter.config.token);
  const runtime = await launch({ CRAFTMAX_BODY: body, CRAFTMAX_OWNER: 'p_19c2b04d',
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root,
    LLM_MODEL: 'model-one', CRAFTMAX_MODELS: 'model-one,model-two' },
  { createHost: hostFactory(capture), createHud: target => createHudSync({ body: target, delayMs: 1, minDwellMs: 0,
    send: async command => { hudCommands.push(command); } }), modelPort: { dispatch: async m => ({ kind: 'llm.reply', correlation_id: m.correlation_id,
    payload: { reply: { reply: 'Native Face answer', action: null } } }) } });
  t.after(() => runtime.close());
  await until(() => runtime.sidecar.view.status.connected);
  const get = path => fetch(runtime.origin + path);
  const post = (path, value) => fetch(runtime.origin + path, { method: 'POST', headers: {
    origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify(value) });
  assert.equal((await (await get('/api/overview')).json()).status.mode, 'coglet');
  const page = await (await get('/')).text();
  assert.match(page, /id="native-model-settings"/);
  assert.match(page, /post\('\/api\/models'/);
  assert.doesNotMatch(page, /id="tab-settings"|\/api\/settings/);
  assert.equal((await get('/api/settings')).status, 404);
  assert.equal((await post('/api/settings', {})).status, 404);
  const settings = await (await get('/api/models')).json();
  assert.deepEqual(Object.keys(settings.selected), ['fast','slow','face','factory']);
  const changed = { ...settings.selected, slow: 'model-two' };
  assert.equal((await post('/api/models', changed)).status, 200);
  assert.deepEqual((await (await get('/api/models')).json()).selected, changed);
  assert.equal((await post('/api/models', { ...changed, face: 'unknown' })).status, 400);
  const abort = new AbortController(); t.after(() => abort.abort());
  const stream = await fetch(runtime.origin + '/api/stream', { signal: abort.signal });
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: snapshot/);
  const response = await post('/api/chat', { text: 'Hello Pip' });
  assert.equal(response.status, 200); assert.equal((await response.json()).accepted, true);
  await until(() => runtime.sidecar.view.chat.some(m => m.text === 'Native Face answer'));
  assert.equal(runtime.sidecar.view.chat.find(m => m.text === 'Native Face answer').receipt, true);
  assert.equal(adapter.applications.find(m => m.method === 'mc.reply').params.args.text, 'Native Face answer');
  let sse = '';
  while (!sse.includes('Native Face answer')) sse += new TextDecoder().decode((await reader.read()).value);
  assert.match(sse, /chat.message/);
  assert.ok(capture.some(e => e.guest === 'face' && e.kind === 'face.say'));
  await until(() => hudCommands.some(command => command.includes('Native Face answer')));
  const trace = await (await get('/api/trace')).json();
  assert.ok(trace.entries.some(e => JSON.stringify(e).includes('Hello Pip')));
  assert.match(await (await get('/api/trace?format=md')).text(), /Native Face answer/);
  assert.equal((await post('/api/voice/hud', { state: 'listening', turn: 'turn1' })).status, 200);
  await until(() => hudCommands.some(command => command.includes('Listening')));
  assert.ok(hudCommands.every(command => command.startsWith(`helper hud ${body} `)));
  assert.equal((await post('/api/helper', { body: 'h_foreign' })).status, 400);
  assert.ok(performance.now() - start < 3000, 'HTTP/SSE native composition must remain under 3s');
  abort.abort();
});

async function launchWithAdapter(t, adapter, createHost) {
  const root = mkdtempSync(join(tmpdir(), 'native-connector-'));
  const token = join(root, 'adapter-token');
  writeFileSync(token, adapter.config.token);
  const runtime = await launch({ CRAFTMAX_BODY: bodyId(1), CRAFTMAX_OWNER: 'p_19c2b04d',
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0',
    CRAFTMAX_STATE_ROOT: root, LLM_MODEL: 'one' }, {
    createHost, modelPort: { dispatch() { throw Error('unexpected inference'); } },
  });
  t.after(async () => { await runtime.close(); rmSync(root, { recursive: true, force: true }); });
  await until(() => runtime.sidecar.view.status.connected);
  const post = async (path, value) => {
    const response = await fetch(runtime.origin + path, { method: 'POST', headers: {
      origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    return { status: response.status, data: await response.json() };
  };
  return { ...runtime, post };
}

for (const expected of ['arrived', 'stopped', 'paced']) test('real Connector first dispatch after Face: ' + expected, async t => {
  const adapter = await endpoint(t, { limits: { actions_per_s_body: 2 } });
  const outcomes = [];
  const respond = adapter.respond;
  adapter.respond = (ws, frame) => {
    if (frame.method === 'mc.stop') return respond(ws, frame);
    const result = frame.method === 'mc.reply'
      ? { code: 'shown', evidence: { shown: frame.params.args.text, moderation: 'passed' } }
      : { code: 'arrived', evidence: { pos: { x: 0, y: 64, z: 0 } } };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, result: { status: 'done', note: '', ...result } }));
  };
  const runtime = await launchWithAdapter(t, adapter, options => ({
    boot: async () => {}, close() {}, trace: () => [],
    async event(guest, event) {
      const output = (type, args) => options.onOutput({ type, guest, action: {
        id: 'a'.repeat(32), correlation_id: event.correlation_id, args,
      } });
      if (event.kind === 'user.request') {
        output('face.say', { text: 'Coming to you' });
        output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
      }
      if (event.kind === 'face.say') output('speech.speak_chunk', event.payload);
      if (event.kind === 'body.receipt') outcomes.push(JSON.parse(event.payload.outcome_json));
    },
  }));
  let competing;
  if (expected === 'paced') {
    const log = runtime.connector.options.log;
    runtime.connector.options.log = entry => {
      log(entry);
      if (entry.direction === 'to_adapter' && entry.message.method === 'mc.goto' && !entry.message.params.args.r) {
        competing = runtime.connector.act('mc.goto', bodyId(1), { r: 2 });
      }
    };
  }
  assert.equal((await runtime.post('/api/chat', { text: 'Come to me' })).status, 200);
  if (expected === 'stopped') {
    await until(() => runtime.sidecar.snapshot().recent_events.some(e => e.type === 'action.start' && e.data.op === 'mc.goto'));
    assert.equal((await runtime.post('/api/cancel', {})).data.paused, true);
    assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.reply', 'mc.stop']);
    assert.deepEqual(outcomes, []);
  } else {
    await until(() => outcomes.length === 1);
    assert.equal(outcomes[0].result.code, expected);
    if (expected === 'paced') {
      assert.equal(outcomes[0].source, 'local');
      assert.equal((await competing).result.code, 'arrived');
      assert.deepEqual(adapter.applications.filter(frame => frame.method === 'mc.goto')
        .map(frame => frame.params.args), [{ r: 2 }]);
    } else {
      assert.equal(outcomes[0].source, 'adapter');
      assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.reply', 'mc.goto']);
    }
  }
});

test('real Connector releases bad_args before reconnect but retains an uncertain Follow', async t => {
  const adapter = await endpoint(t, { hold: true });
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => {}, close() {}, trace: () => [], event: async () => {},
  }));
  const follow = args => runtime.post('/api/action', { op: 'mc.follow', args: { player: 'p_19c2b04d', dist: 3, seconds: 5, ...args } });
  const result = code => runtime.sidecar.snapshot().recent_events.some(e =>
    e.type === 'action.result' && e.data.op === 'mc.follow' && e.data.receipt?.result?.code === code);
  const reconnect = async () => {
    const connections = adapter.connections;
    adapter.latest.terminate();
    await until(() => adapter.connections > connections && runtime.sidecar.view.status.connected);
  };
  assert.equal((await follow({ invalid_property: true })).status, 200);
  await until(() => result('bad_args'));
  assert.equal(adapter.applications.length, 0);
  await reconnect();
  assert.equal((await runtime.post('/api/chat', { text: 'Fresh turn' })).status, 200);
  await until(() => !runtime.sidecar.view.status.busy);

  assert.equal((await follow({})).status, 200);
  await until(() => adapter.applications.length === 1);
  await reconnect();
  assert.ok(result('disconnected'));
  assert.equal((await runtime.post('/api/chat', { text: 'Still reserved' })).status, 400);
  assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.follow']);
});
