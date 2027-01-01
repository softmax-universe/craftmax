// Offline transport proof: real Rust/Wasm product, real proxy, loopback model/adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { launch } from '../run.mjs';

const binary = process.env.COGLET_BIN;
test('resident overview/chat/trace execute native product and recover committed history through proxy',
  { skip: !binary && 'COGLET_BIN required; enabled by native CI', timeout: 120000 }, async t => {
  await access(binary);
  const { WebSocketServer } = createRequire(resolve('driver/package.json'))('ws');
  const root = await mkdtemp(join(tmpdir(), 'resident-product-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const token = join(root, 'token'); await writeFile(token, 'fixture-adapter-token');
  const adapter = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(adapter, 'listening');
  t.after(() => { for (const ws of adapter.clients) ws.terminate(); adapter.close(); });
  const calls = []; let releaseAction, releaseModel;
  const state = { body: 'h_pip', data: { pos: { x: 1, y: 70, z: 2 }, hp: 20,
    owner: { player: 'p_owner', online: true, pos: { x: 3, y: 70, z: 4 },
      snapshot: { pos: { x: 3, y: 70, z: 4 }, looking_at: { x: 5, y: 69, z: 6 } } },
    scan: Array.from({ length: 400 }, (_, x) => ({ pos: { x, y: 70, z: 2 }, block: 'minecraft:stone' })) } };
  adapter.on('connection', ws => ws.on('message', raw => {
    const v = JSON.parse(raw);
    if (v.method === 'hello') {
      assert.equal(v.params.token, 'fixture-adapter-token');
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { version: '0.1', session: 'fixture-session' } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.appeared', params: { body: 'h_pip', data: { kind: 'allay', capabilities: { ops: ['mc.query', 'mc.stop'] } } } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: state }));
    } else {
      calls.push(v);
      releaseAction = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { status: 'done', evidence: { fixture: true } } }));
    }
  }));
  const models = [];
  const model = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    models.push(JSON.parse(raw));
    if (models.at(-1).model === 'gpt-5.4-nano') {
      res.writeHead(200, { 'content-type': 'application/json' });
      const prompt = JSON.parse(models.at(-1).messages.find(m => m.role === 'user').content);
      const decision = prompt.steering_contract
        ? { steer_kind: 'replace', concierge_reply: null }
        : { route: 'plan', concierge_reply: 'I’ll check your inventory.' };
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
      return;
    }
    const decision = models.length === 2
      ? { thought: null, reply: null, action: { skill: 'query', args_json: '{"what":"inventory"}' }, disposition: 'needs_help', construction_required: false, completion_requirements: [] }
      : { thought: null, reply: 'Inventory checked.', action: null, disposition: 'done', construction_required: false, completion_requirements: [] };
    const send = () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })); };
    if (models.length === 2) releaseModel = send; else send();
  });
  await once(model.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { model.closeAllConnections(); model.close(); });
  async function processReady(args, env) {
    const child = spawn(binary, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let errors = ''; child.stderr.on('data', c => errors += c);
    t.after(() => { child.kill(); });
    let data = ''; for await (const c of child.stdout) { data += c; if (data.includes('\n')) return { child, ready: JSON.parse(data.split('\n')[0]) }; }
    throw Error(`daemon exited ${errors}`);
  }
  const init = spawn(binary, ['--init', '--approve-bootstrap', join(root, 'state')], { stdio: 'ignore' });
  assert.equal((await once(init, 'exit'))[0], 0);
  async function start() {
    const p = await processReady(['--daemon', join(root, 'state'), '127.0.0.1:0'], {
      CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_URL: `http://127.0.0.1:${model.address().port}/v1/chat/completions`,
      CRAFTMAX_MODEL: 'offline-fixture', CRAFTMAX_MODEL_KEY: 'fixture-model-token',
      CRAFTMAX_FAST_MODEL: 'gpt-5.4-nano'
    });
    const endpoint = `http://${p.ready.listen}`;
    const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
    t.after(() => ui.close());
    return { ...p, ...ui, endpoint };
  }
  const get = async (url, path) => (await fetch(url + path)).json();
  async function until(fn) {
    const end = Date.now() + 20000;
    while (true) { const v = await fn(); if (v) return v; if (Date.now() > end) throw Error('native progress deadline'); await new Promise(r => setTimeout(r, 20)); }
  }
  let d = await start();
  const initial = await until(async () => { const v = await get(d.origin, '/api/overview'); return v.state?.data?.hp === 20 && v; });
  assert.equal(initial.server_session, 'fixture-session'); assert.equal(initial.status.connected, true);
  assert.deepEqual(initial.state, state); assert.deepEqual(initial.bodies, [{ body: 'h_pip', data: { kind: 'allay', capabilities: { ops: ['mc.query', 'mc.stop'] } } }]);
  assert.equal(initial.memory.world.builds, null); assert.deepEqual(initial.native.factory.tasks, []);
  const observer = await fetch(d.origin + '/api/stream');
  const reader = observer.body.getReader();
  t.after(() => reader.cancel().catch(() => {}));
  let observed = '';
  const observing = (async () => {
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      observed += decoder.decode(value, { stream: true });
    }
  })();
  const admission = await (await fetch(d.endpoint + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Check inventory', source: 'text' }) })).json();
  assert.equal(admission.ok, true); assert.equal(admission.steering, false); assert.match(admission.correlation_id, /^[0-9a-f]{32}$/);
  await until(() => releaseModel);
  const waiting = await until(async () => {
    const v = await get(d.origin, '/api/overview');
    return v.chat?.some(c => c.role === 'cogent' && c.text === 'I’ll check your inventory.') && v;
  });
  assert.equal(waiting.status.busy, true);
  assert.equal(calls.length, 0, 'acknowledgement does not dispatch or claim a world effect');
  assert.equal(models.length, 2, 'Fast speaks while the first Slow planner completion is held');
  assert.equal(models[0].model, 'gpt-5.4-nano');
  assert.equal(models[1].model, 'offline-fixture');
  const prompt = JSON.parse(models[1].messages.find(m => m.role === 'user').content);
  assert.equal(prompt.concierge_acked, true);
  assert.equal(prompt.concierge_reply, 'I’ll check your inventory.');
  releaseModel(); await until(() => releaseAction);
  assert.equal(calls[0].method, 'mc.query'); assert.equal(calls[0].params.body, 'h_pip');
  assert.equal((await get(d.origin, '/api/overview')).status.busy, true);
  const steering = await (await fetch(d.origin + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Use the nearby chest' }) })).json();
  assert.deepEqual(steering, { ok: true, accepted: true, steering: true, correlation_id: admission.correlation_id });
  releaseAction();
  await until(() => models.length === 4);
  const classification = JSON.parse(models[2].messages.find(m => m.role === 'user').content);
  assert.ok(classification.steering_contract);
  assert.equal(classification.steering_text, 'Use the nearby chest');
  const redirected = JSON.parse(models[3].messages.find(m => m.role === 'user').content);
  assert.equal(redirected.active_request, 'Use the nearby chest', 'resident steering supersedes the old flight goal instead of appending to it');
  assert.equal(redirected.owner_request, 'Use the nearby chest');
  const done = await until(async () => { const v = await get(d.origin, '/api/overview'); return v.chat?.some(c => c.text === 'Inventory checked.') && v.status.busy === false && v; });
  assert.deepEqual(done.chat.map(c => [c.role, c.text]), [['user', 'Check inventory'], ['cogent', 'I’ll check your inventory.'], ['user', 'Use the nearby chest'], ['cogent', 'On it.'], ['cogent', 'Inventory checked.']]);
  await until(() => observed.includes('Inventory checked.'));
  await reader.cancel(); await observing;
  const events = observed.split('\n\n').flatMap(frame => {
    const data = frame.split('\n').find(line => line.startsWith('data: '));
    return data ? [JSON.parse(data.slice(6))] : [];
  });
  assert.deepEqual(events.filter(e => e.type === 'action' && e.data?.capability === 'face.say')
    .map(e => e.data.args.text), ['I’ll check your inventory.', 'On it.', 'Inventory checked.']);
  const trace = await get(d.origin, '/api/trace');
  assert.deepEqual(trace.entries.map(e => e.phase), ['dispatch-attempt', 'result']);
  assert.deepEqual(trace.entries.map(e => e.seq), [1, 2]);
  assert.equal(trace.entries[1].status, 'done'); assert.equal(trace.entries[1].source, 'adapter');
  for (const path of ['/api/overview', '/api/trace']) {
    assert.equal(await (await fetch(d.origin + path)).text(), await (await fetch(d.endpoint + path)).text());
    assert.equal((await fetch(d.origin + path, { headers: { origin: 'https://foreign.invalid' } })).status, 403);
  }
  assert.equal((await fetch(d.origin + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(32769) })).status, 413);
  for (const ws of adapter.clients) {
    ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.appeared', params: { body: 'h_dot', data: { kind: 'golem' } } }));
    ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.vanished', params: { body: 'h_dot' } }));
  }
  const roster = await until(async () => { const v = await get(d.origin, '/api/overview'); return v.bodies?.length === 1 && v; });
  assert.deepEqual(roster.bodies, initial.bodies);
  assert.deepEqual(roster.state, state);
  for (const ws of adapter.clients) ws.terminate();
  const disconnected = await until(async () => { const v = await get(d.origin, '/api/overview'); return v.status.connected === false && v; });
  assert.equal(disconnected.state, null); assert.equal(disconnected.server_session, null); assert.equal(disconnected.bodies, null);
  assert.deepEqual(disconnected.chat, done.chat);
  await d.close(); d.child.kill(); await once(d.child, 'exit');
  d = await start();
  const recovered = await get(d.origin, '/api/overview');
  assert.deepEqual(recovered.chat, done.chat);
  assert.equal(recovered.status.busy, false, 'committed settled state survives restart');
  assert.deepEqual(recovered.memory, done.memory);
  const duplicate = await (await fetch(d.origin + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Repeat', steering: false, correlation_id: admission.correlation_id }) })).json();
  assert.equal(duplicate.ok, false, 'recovered requests retain no-replay admission');
  assert.deepEqual(await get(d.origin, '/api/trace'), trace);
  assert.equal(models.length, 4); assert.equal(calls.length, 1, 'restart never replays work');
});
