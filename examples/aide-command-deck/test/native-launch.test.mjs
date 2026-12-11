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
