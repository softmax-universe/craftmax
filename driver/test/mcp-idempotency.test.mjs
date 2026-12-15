import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../src/mcp.mjs';
import { AgentSession } from '../src/agent-session.mjs';

const example = n => JSON.parse(fs.readFileSync(new URL(`../../spec/v0.1/examples/valid/${n}.json`, import.meta.url))).message;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) {
  for (let i = 0; i < 300; i++) { if (fn()) return; await sleep(5); }
  throw Error('stand-in did not settle');
}
async function fixture(t, limits = {}) {
  const wire = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(wire, 'listening');
  let socket, seq = 0, hold = false;
  const frames = [];
  const send = m => { m.params.seq = ++seq; m.params.at = Date.now(); socket.send(JSON.stringify(m)); };
  const reply = m => socket.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} } }));
  wire.on('connection', ws => {
    socket = ws;
    ws.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.method === 'hello') {
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: example('hello.result').result }));
        send(example('event.body.appeared')); return;
      }
      frames.push(m);
      if (!hold) reply(m);
    });
  });
  const session = await new AgentSession(undefined, 1000, { endpoint: {
    url: `ws://127.0.0.1:${wire.address().port}`, token: 'synthetic-test-only',
  } }).connect();
  await until(() => session.helpers.size === 1);
  const body = session.body();
  const server = createMcpServer(session, { idempotency: limits });
  const client = new Client({ name: 'operation-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); await client.connect(b);
  t.after(async () => {
    session.close(); await client.close(); await server.close();
    for (const ws of wire.clients) ws.terminate();
    await new Promise(r => wire.close(r));
  });
  const call = (id, args = {}, name = 'mc_dig') => client.callTool({ name,
    arguments: name === 'mc_dig' ? { x: 1, y: 78, z: 1, expectedBlock: 'minecraft:dirt', ...args } : args,
    ...(id === undefined ? {} : { _meta: { operation_id: id } }),
  });
  return { call, frames, body, session, send, reply, hold: v => { hold = v; }, disconnect: () => socket.close() };
}
const error = (response, code) => { assert.equal(response.isError, true); assert.match(response.content[0].text, new RegExp(code)); };

test('SDK concurrent and settled explicit ID duplicates emit one adapter frame; canonical arguments', async t => {
  const f = await fixture(t); f.hold(true);
  const first = f.call('dig-1');
  await until(() => f.frames.length === 1);
  const duplicate = f.call('dig-1', { body: f.body, deadline_s: 10 });
  await sleep(25); assert.equal(f.frames.length, 1);
  f.reply(f.frames[0]);
  const result = await first;
  assert.deepEqual(await duplicate, result);
  assert.deepEqual(await f.call('dig-1'), result);
  assert.equal(f.frames.length, 1);
  assert.match(f.frames[0].id, /^session-act-/); // no caller-controlled wire ID
  error(await f.call('dig-1', { x: 2 }), 'operation_conflict');
  error(await f.call('dig-1', { deadline_s: 11 }), 'operation_conflict');
  error(await f.call('dig-1', { body: 'h_other' }), 'operation_generation_unavailable');
  error(await f.call('dig-1', {}, 'mc_stop'), 'operation_conflict');
  assert.equal(f.frames.length, 1);
});

test('SDK ID binds selected body and physical generation, not changing state snapshots', async t => {
  const f = await fixture(t);
  const original = await f.call('bound');
  f.send(example('event.mc.state'));
  await until(() => f.session.helpers.get(f.body).state !== null);
  assert.deepEqual(await f.call('bound'), original);
  const second = example('event.body.appeared'); second.params.body = 'h_other'; f.send(second);
  await until(() => f.session.helpers.size === 2);
  error(await f.call('bound', { body: 'h_other' }), 'operation_conflict');
  f.send(example('event.body.gone.removed')); f.send(example('event.body.appeared'));
  await until(() => f.session.history.filter(m => m.method === 'body.appeared').length === 3);
  error(await f.call('bound', { body: f.body }), 'operation_conflict');
  assert.equal(f.frames.length, 1);
});

test('SDK bounded capacity pins pending and uncertain effects beyond expiry; settled records expire', async t => {
  let now = 0;
  const f = await fixture(t, { capacity: 1, retentionMs: 10, now: () => now });
  f.hold(true);
  const pending = f.call('pending'); await until(() => f.frames.length === 1);
  now = 100;
  error(await f.call('other'), 'operation_capacity');
  const duplicate = f.call('pending');
  f.reply(f.frames[0]); await pending; await duplicate;
  error(await f.call('other'), 'operation_capacity');
  now = 111; f.hold(false);
  assert.ok(!(await f.call('other')).isError);
  assert.equal(f.frames.length, 2);
  // A thrown/lost response is not a confirmed result, even after TTL.
  f.hold(true); now = 122;
  const uncertain = f.call('lost'); await until(() => f.frames.length === 3);
  f.disconnect();
  error(await uncertain, 'operation_uncertain');
  await until(() => f.session.closed);
  now = 1e9;
  error(await f.call('lost'), 'closed|disconnected');
  assert.equal(f.frames.length, 3);
});

test('SDK physical replacement while queued fences final socket admission', async t => {
  const f = await fixture(t);
  f.session.connector.pacer.lastConnection = performance.now() + 150;
  const pending = f.call('queued');
  await sleep(20);
  f.send(example('event.body.appeared'));
  await until(() => f.session.history.filter(m => m.method === 'body.appeared').length === 2);
  error(await pending, 'operation_uncertain');
  assert.equal(f.frames.length, 0);
  error(await f.call('queued'), 'operation_conflict');
});

test('SDK timeout with live session pins uncertainty and capacity indefinitely', async t => {
  let now = 0;
  const f = await fixture(t, { capacity: 1, retentionMs: 1, now: () => now });
  const act = f.session.connector.act.bind(f.session.connector);
  f.session.connector.act = (op, body, args, options) => act(op, body, args, { ...options, timeoutMs: 30 });
  f.hold(true);
  error(await f.call('timeout'), 'operation_uncertain');
  assert.equal(f.frames.length, 1); assert.equal(f.session.closed, false);
  now = 1e9;
  error(await f.call('timeout'), 'operation_uncertain');
  error(await f.call('other'), 'operation_capacity');
  f.reply(f.frames[0]); await sleep(20);
  error(await f.call('timeout'), 'operation_uncertain');
  assert.equal(f.frames.length, 1);
});

test('SDK oversized settled results retain a bounded uncertainty tombstone, never replay', async t => {
  let now = 0;
  const f = await fixture(t, { capacity: 1, retentionMs: 10, maxResultBytes: 1, now: () => now });
  error(await f.call('large'), 'operation_uncertain');
  now = 100;
  error(await f.call('large'), 'operation_uncertain');
  error(await f.call('new'), 'operation_capacity');
  assert.equal(f.frames.length, 1);
});

test('SDK legacy requests ignore JSON-RPC identity and observation metadata; malformed explicit IDs never send', async t => {
  const f = await fixture(t);
  await f.call(undefined); await f.call(undefined);
  assert.equal(f.frames.length, 2);
  assert.notEqual(f.frames[0].id, f.frames[1].id);
  for (const id of ['', 7, null, 'x'.repeat(257)]) error(await f.call(id), 'invalid operation_id');
  assert.equal(f.frames.length, 2);
  const before = await f.call('observation', {}, 'helpers');
  f.send(example('event.body.gone.removed')); await until(() => f.session.helpers.size === 0);
  const after = await f.call('observation', {}, 'helpers');
  assert.equal(before.structuredContent.helpers.length, 1);
  assert.equal(after.structuredContent.helpers.length, 0);
  assert.equal(f.frames.length, 2);
});
