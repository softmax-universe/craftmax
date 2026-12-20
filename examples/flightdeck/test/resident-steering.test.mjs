// Offline native/Wasm + loopback adapter proof, not physical Fabric acceptance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { launch } from '../run.mjs';

const binary = process.env.COGLET_BIN;
for (const additive of [false, true]) test(`resident steering ${additive ? 'preserves additive work' : 'fences a native clear composite before the next parcel'}`,
  { skip: !binary && 'COGLET_BIN required; native CI enables this', timeout: 120000 }, async t => {
  const { WebSocketServer } = createRequire(resolve('driver/package.json'))('ws');
  const root = await mkdtemp(join(tmpdir(), 'resident-follow-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const token = join(root, 'token'); await writeFile(token, 'fixture-token');
  const adapter = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(adapter, 'listening');
  t.after(() => { for (const ws of adapter.clients) ws.terminate(); adapter.close(); });
  const calls = [], held = [];
  const op = additive ? 'mc.query' : 'mc.clear_area';
  const state = { body: 'h_pip', data: { pos: { x: 1, y: 77, z: 2 }, hp: 20,
    owner: { player: 'p_owner', online: true, pos: { x: -9.5, y: 77, z: -2.5 } } } };
  adapter.on('connection', ws => ws.on('message', raw => {
    const v = JSON.parse(raw);
    if (v.method === 'hello') {
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { version: '0.1', session: 'follow-session' } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.appeared', params: { body: 'h_pip', data: { kind: 'allay', capabilities: { ops: ['mc.clear_area', 'mc.query', 'mc.stop'] } } } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: state }));
    } else {
      calls.push(v);
      const reply = status => ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { status } }));
      if (v.method === op) held.push(reply); else reply('done');
    }
  }));
  let models = 0, classifications = 0; const prompts = [];
  const model = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const prompt = JSON.parse(JSON.parse(raw).messages.find(m => m.role === 'user').content);
    if (prompt.steering_contract) {
      classifications++;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ steer_kind: additive ? 'refine' : 'replace', concierge_reply: null }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    }
    if (raw.includes('Fast concierge')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ route: 'plan', concierge_reply: null }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })); }
    models++;
    prompts.push(JSON.parse(JSON.parse(raw).messages.find(m => m.role === 'user').content));
    const decision = models === 1
      ? { thought: null, reply: null, action: additive ? { skill: 'query', args_json: JSON.stringify({ what: 'inventory' }) } : { skill: 'clear_area', args_json: JSON.stringify({ x: 0, y: 78, z: 0, x2: 9, y2: 81, z2: 9, floor_y: 77 }) }, disposition: 'needs_help' }
      : { thought: null, reply: 'Redirected.', action: null, disposition: 'done' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } }));
  });
  await once(model.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { model.closeAllConnections(); model.close(); });
  const init = spawn(binary, ['--init', '--approve-bootstrap', join(root, 'state')], { stdio: 'ignore' });
  assert.equal((await once(init, 'exit'))[0], 0);
  const child = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], {
    env: { ...process.env, CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_URL: `http://127.0.0.1:${model.address().port}/v1/chat/completions`, CRAFTMAX_MODEL: 'offline-fixture', CRAFTMAX_FAST_MODEL: 'offline-fast-fixture', CRAFTMAX_MODEL_KEY: 'fixture-token' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  let errors = ''; child.stderr.on('data', c => errors += c);
  let data = '', endpoint;
  for await (const c of child.stdout) { data += c; if (data.includes('\n')) { endpoint = `http://${JSON.parse(data.split('\n')[0]).listen}`; break; } }
  assert.ok(endpoint, errors);
  const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
  t.after(() => ui.close());
  const get = async path => (await fetch(ui.origin + path)).json();
  const post = async (path, value) => (await fetch(ui.origin + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })).json();
  async function until(fn) {
    const end = Date.now() + 20000;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 20)); }
    throw Error('native follow progress deadline');
  }
  await until(async () => (await get('/api/overview')).state?.body === 'h_pip');
  const admission = await post('/api/chat', { text: 'Clear the grounded area above floor 77' });
  assert.equal(admission.accepted, true);
  await until(() => held.length === 1);
  assert.equal(models, 1);
  assert.equal(calls[0].method, op);
  assert.equal(calls[0].params.body, 'h_pip');
  const redirect = await post('/api/chat', { text: additive ? 'Also inspect my chest' : 'Leave the clearing and inspect my chest' });
  assert.equal(redirect.steering, true);
  assert.equal(redirect.correlation_id, admission.correlation_id);
  assert.equal(held.length, 1, 'a held receipt prevents a second parcel');
  // Admission queues Fast classification; replacement is committed only when
  // its cancellation reaches the adapter, not when /api/chat returns.
  await until(() => classifications === 1 && (additive || calls.some(c => c.method === 'mc.stop')));
  held[0]('done');
  await until(async () => (await get('/api/overview')).status.busy === false);
  assert.equal(models, 2);
  if (additive) {
    assert.ok(prompts[1].active_request.startsWith('Clear the grounded area above floor 77'));
    assert.ok(prompts[1].active_request.includes('keep all earlier unfinished work'));
    assert.ok(prompts[1].active_request.endsWith('Also inspect my chest'));
  } else assert.equal(prompts[1].active_request, 'Leave the clearing and inspect my chest');
  assert.equal(calls.filter(c => c.method === op).length, 1,
    'superseded native composite must not continue clearing after its held receipt');
  const trace = await get('/api/trace');
  assert.equal(trace.entries.filter(e => e.op === op && e.phase === 'dispatch-attempt').length, 1);
});
