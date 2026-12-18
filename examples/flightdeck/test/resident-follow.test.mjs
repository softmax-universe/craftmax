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
test('native follow_owner renews confirmed legs and never renews after Stop',
  { skip: !binary && 'COGLET_BIN required; native CI enables this', timeout: 120000 }, async t => {
  const { WebSocketServer } = createRequire(resolve('driver/package.json'))('ws');
  const root = await mkdtemp(join(tmpdir(), 'resident-follow-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const token = join(root, 'token'); await writeFile(token, 'fixture-token');
  const adapter = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(adapter, 'listening');
  t.after(() => { for (const ws of adapter.clients) ws.terminate(); adapter.close(); });
  const calls = [], held = [];
  const state = { body: 'h_pip', data: { pos: { x: 1, y: 77, z: 2 }, hp: 20,
    owner: { player: 'p_owner', online: true, pos: { x: -9.5, y: 77, z: -2.5 } } } };
  adapter.on('connection', ws => ws.on('message', raw => {
    const v = JSON.parse(raw);
    if (v.method === 'hello') {
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { version: '0.1', session: 'follow-session' } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.appeared', params: { body: 'h_pip', data: { kind: 'allay', capabilities: { ops: ['mc.follow', 'mc.stop'] } } } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: state }));
    } else {
      calls.push(v);
      const reply = status => ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { status } }));
      if (v.method === 'mc.follow') held.push(reply); else reply('done');
    }
  }));
  let models = 0;
  const model = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    if (raw.includes('Fast concierge')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ route: 'plan', concierge_reply: null }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })); }
    models++;
    const decision = { thought: null, reply: 'Following you.', action: { skill: 'follow_owner', args_json: '{"dist":2}' }, disposition: 'needs_help' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } }));
  });
  await once(model.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { model.closeAllConnections(); model.close(); });
  const init = spawn(binary, ['--init', '--approve-bootstrap', join(root, 'state')], { stdio: 'ignore' });
  assert.equal((await once(init, 'exit'))[0], 0);
  const child = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], {
    env: { ...process.env, CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_URL: `http://127.0.0.1:${model.address().port}/v1/chat/completions`, CRAFTMAX_MODEL: 'offline-fixture', CRAFTMAX_MODEL_KEY: 'fixture-token' },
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
  const admission = await post('/api/chat', { text: 'follow me' });
  assert.equal(admission.accepted, true);
  await until(() => held.length === 1);
  assert.equal(models, 1);
  assert.deepEqual(calls[0].params.args, { dist: 2, seconds: 5 });
  assert.equal(calls[0].params.body, 'h_pip');
  assert.equal((await get('/api/overview')).status.busy, true);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(held.length, 1, 'no renewal before the receipt');
  held[0]('done');
  await until(() => held.length === 2);
  assert.equal(models, 1, 'Actor renews without a Slow call');
  const stop = await post('/api/command', { op: 'stop', turn: admission.correlation_id, body: 'h_pip' });
  assert.equal(stop.ok, true);
  held[1]('done'); // A late successful leg must not resurrect follow.
  await until(async () => (await get('/api/overview')).status.busy === false);
  await new Promise(r => setTimeout(r, 200));
  assert.equal(held.length, 2);
  assert.ok(calls.some(c => c.method === 'mc.stop'));
  const trace = await get('/api/trace');
  assert.equal(trace.entries.filter(e => e.op === 'mc.follow' && e.phase === 'dispatch-attempt').length, 2);
  assert.equal(trace.entries.filter(e => e.op === 'mc.follow' && e.phase === 'result' && e.status === 'done').length, 2);
});

test('non-additive steer interrupts active follow_owner with ordered mc.stop and replaces Working On immediately',
  { skip: !binary && 'COGLET_BIN required; native CI enables this', timeout: 120000 }, async t => {
  const { WebSocketServer } = createRequire(resolve('driver/package.json'))('ws');
  const root = await mkdtemp(join(tmpdir(), 'resident-follow-steer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const token = join(root, 'token'); await writeFile(token, 'fixture-token');
  const adapter = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(adapter, 'listening');
  t.after(() => { for (const ws of adapter.clients) ws.terminate(); adapter.close(); });
  const calls = [], heldFollows = [];
  let releaseStop;
  const state = { body: 'h_pip', data: { pos: { x: 1, y: 77, z: 2 }, hp: 20,
    owner: { player: 'p_owner', online: true, pos: { x: -9.5, y: 77, z: -2.5 } } } };
  adapter.on('connection', ws => ws.on('message', raw => {
    const v = JSON.parse(raw);
    if (v.method === 'hello') {
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { version: '0.1', session: 'follow-session' } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.appeared', params: { body: 'h_pip', data: { kind: 'allay', capabilities: { ops: ['mc.follow', 'mc.stop', 'mc.clear_area', 'mc.place'] } } } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: state }));
    } else {
      calls.push(v);
      const reply = (status, extra = {}) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: v.id, result: { status, ...extra } }));
      if (v.method === 'mc.follow') heldFollows.push(reply);
      else if (v.method === 'mc.stop') releaseStop = () => {
        for (const cancelFollow of heldFollows.splice(0)) cancelFollow('cancelled');
        reply('done', { code: 'stopped' });
      };
      else reply('done', { code: 'placed', evidence: { completed: 1 } });
    }
  }));
  const prompts = [];
  const model = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    if (raw.includes('Fast concierge')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ route: 'plan', concierge_reply: null }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })); }
    const body = JSON.parse(raw);
    const prompt = JSON.parse(body.messages.find(m => m.role === 'user').content);
    prompts.push(prompt);
    const decision = prompt.active_request === 'Build a large farmhouse'
      ? (prompt.adapter_receipts_json.length === 0
          ? { thought: 'Start build', reply: null, action: { skill: 'place', args_json: '{"x":2,"y":77,"z":2,"block":"minecraft:stone_bricks"}' }, disposition: 'needs_help' }
          : { thought: 'Done', reply: 'Farmhouse started.', action: null, disposition: 'done' })
      : { thought: null, reply: 'Following you.', action: { skill: 'follow_owner', args_json: '{"dist":2}' }, disposition: 'needs_help' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } }));
  });
  await once(model.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { model.closeAllConnections(); model.close(); });
  const init = spawn(binary, ['--init', '--approve-bootstrap', join(root, 'state')], { stdio: 'ignore' });
  assert.equal((await once(init, 'exit'))[0], 0);
  const child = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], {
    env: { ...process.env, CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_URL: `http://127.0.0.1:${model.address().port}/v1/chat/completions`, CRAFTMAX_MODEL: 'offline-fixture', CRAFTMAX_MODEL_KEY: 'fixture-token' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  let data = '', endpoint;
  for await (const c of child.stdout) { data += c; if (data.includes('\n')) { endpoint = `http://${JSON.parse(data.split('\n')[0]).listen}`; break; } }
  const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
  t.after(() => ui.close());
  const get = async path => (await fetch(ui.origin + path)).json();
  const post = async (path, value) => (await fetch(ui.origin + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })).json();
  async function until(fn) {
    const end = Date.now() + 20000;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 20)); }
    throw Error('steer preemption deadline');
  }
  await until(async () => (await get('/api/overview')).state?.body === 'h_pip');
  const first = await post('/api/chat', { text: 'Follow me' });
  assert.equal(first.accepted, true);
  await until(() => heldFollows.length === 1);
  const steer = await post('/api/chat', { text: 'Build a large farmhouse' });
  assert.equal(steer.steering, true);
  await until(() => releaseStop);
  // While mc.stop is in flight, mc.place MUST NOT have dispatched yet (ordered barrier).
  assert.equal(calls.filter(c => c.method === 'mc.place').length, 0);
  const ovDuringStop = await get('/api/overview');
  assert.ok(ovDuringStop.chat.some(c => c.role === 'cogent' && c.text === 'On it now.'));
  releaseStop();
  await until(async () => (await get('/api/overview')).status.busy === false);
  const methods = calls.map(c => c.method);
  const stopIdx = methods.indexOf('mc.stop');
  const placeIdx = methods.indexOf('mc.place');
  assert.ok(stopIdx >= 0 && placeIdx > stopIdx, `expected mc.stop before mc.place: ${methods}`);
  assert.equal(prompts.at(-1).active_request, 'Build a large farmhouse');
});
