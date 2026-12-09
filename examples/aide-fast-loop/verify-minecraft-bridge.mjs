// In-repo conformance proof: real policy + bridge + Connector + two real WebSocket hops.
// The adapter is a local deterministic fixture, not Paper. No inference is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fastLoop } from './daemon.mjs';

const root = new URL('../../', import.meta.url);
const load = path => import(new URL(path, root));
const { WebSocketServer } = await load('connector/node_modules/ws/wrapper.mjs');
const { Connector } = await load('connector/index.mjs');
const { Aide2Bridge } = await load('connector/aide2.mjs');
const { endpoint, until, bodyId } = await load('connector/test/endpoint.mjs');
const { validateMessage } = await load('driver/src/schema.mjs');
const fixture = name => JSON.parse(readFileSync(new URL(`spec/v0.1/examples/valid/event.${name}.json`, root))).message;

test('real CraftMax bridge accepts policy follow/stop/dig, with strict adapter wire validation and zero builder wakes', { timeout: 15_000 }, async (t) => {
  const e = await endpoint(t, { hold: true });
  e.hold = false;
  let active;
  function state(task = null) {
    const message = fixture('mc.state');
    Object.assign(message.params, { body: bodyId(1), at: Date.now(), seq: ++e.latest.seq });
    message.params.data.task = task;
    e.latest.send(JSON.stringify(message));
  }
  e.respond = (ws, m) => {
    assert.equal(validateMessage('to_adapter', m).ok, true, JSON.stringify(m));
    if (m.method === 'mc.follow') { active = m.id; state(m.id); return; }
    if (m.method === 'mc.stop') {
      if (active) ws.send(JSON.stringify({ jsonrpc: '2.0', id: active, result: { status: 'cancelled', code: 'stopped', note: '', evidence: {} } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { status: 'done', code: 'stopped', note: '', evidence: { cancelled: active ?? null } } }));
      active = null; state(); return;
    }
    assert.equal(m.method, 'mc.dig');
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { status: 'done', code: 'broken', note: '', evidence: { changed: [], held: null } } }));
    state();
  };
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0, handleProtocols: protocols => protocols.has('aide.2') ? 'aide.2' : false });
  await once(relay, 'listening');
  t.after(async () => { for (const ws of relay.clients) ws.terminate(); await new Promise(resolve => relay.close(resolve)); });
  let backend, registration, loop;
  const pending = new Map();
  relay.on('connection', (ws, req) => {
    assert.equal(req.url, '/v2/workspaces/fixture/aide/2/frontend');
    backend = ws;
    ws.once('message', data => {
      assert.deepEqual(JSON.parse(data), { auth: { token: 'fixture-relay' } });
      ws.send(JSON.stringify({ binding: { version: '2', max_message_bytes: 1048576 } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: randomUUID(), method: 'aide.presence', params: { present: true } }));
      ws.on('message', data => {
        const m = JSON.parse(data);
        if (m.method === 'hello') {
          registration = m.params;
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { chat: { thread: 'fixture-thread', busy: false } } }));
        } else if (m.method === 'sense') loop?.sense(m.params);
        else if (!m.method && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      });
    });
  });
  const connector = new Connector({ servers: [e.config], minIntervalMs: 1 });
  const bridge = new Aide2Bridge({ connector, platformURL: `http://127.0.0.1:${relay.address().port}`, workspaceId: 'fixture', token: 'fixture-relay' });
  t.after(() => bridge.stop()); bridge.start();
  await until(() => bridge.ready && registration?.actuators.some(a => a.name === 'mc_follow'));
  const request = async (method, params) => {
    const id = randomUUID();
    const answer = new Promise(resolve => pending.set(id, resolve));
    backend.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    const m = await answer;
    assert.equal(m.error, undefined, JSON.stringify(m.error));
    return m.result;
  };
  const owner = fixture('body.appeared').params.data.owner.player;
  const calls = [];
  loop = fastLoop({ body: bodyId(1), owner, io: { async call(call) {
    calls.push(call);
    if (call.command === 'pull') return (await request('pull', { sensor: call.name, args: call.args })).value;
    if (call.command === 'registry') return { apps: [{ ...registration, connected: true }] };
    if (call.command === 'act') return (await request('act', { actuator: call.name, args: call.args })).result;
    if (call.command === 'pass') return 'Passed.';
    throw new Error(`Unexpected model/builder command: ${call.command}`);
  } } });
  await request('subscribe', { sensor: 'mc_state', interval_ms: 50 });
  state(); await until(() => loop.state());
  for (const [index, text] of ['have Pip follow me', 'stop', 'dig 12 80 8'].entries()) {
    await loop.handle({ id: `command-${index}`, session: 'fixture-thread', text });
    // Separate distinct user commands by the advertised per-body action admission gap; never retry a refusal.
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  assert.deepEqual(e.applications.map(m => m.method), ['mc.follow', 'mc.stop', 'mc.dig']);
  const receipts = calls.filter(c => c.command === 'pass').map(c => c.text);
  assert.match(receipts[0], /; started\./);
  assert.match(receipts[1], /; done\./);
  assert.match(receipts[2], /; done\./);
  assert.equal(calls.filter(c => ['prompt', 'ask', 'complete'].includes(c.command)).length, 0);
  console.log(JSON.stringify({ adapterActions: e.applications.map(m => m.method), followPlayer: e.applications[0].params.args.player, builderWakes: 0, receipts: ['started', 'done', 'done'] }));
});