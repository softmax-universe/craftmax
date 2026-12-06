import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { Connector } from '../src/client.mjs';
import { WebSocket } from '../node_modules/ws/wrapper.mjs';
import { once } from 'node:events';
import { connect } from 'node:net';

// Synthetic transport-only session, never claims a helper/world action succeeded.
test('post-result events follow both first response and replay with immutable request snapshots', async t => {
  let emit, calls = 0, published = 0;
  const token = 'transport-only-test';
  const endpoint = await startEndpoint({ token, createSession: () => ({
    close() {}, announce(fn) { emit = fn; },
    act(request) { calls++; request.id = 'mutated'; return { status: 'rejected', code: 'unknown_body', note: '', evidence: {} }; },
    afterResult(request, result) {
      assert.equal(request.id, 'original'); assert.equal(request.params.body, 'h_one');
      result.note = 'mutated hook result'; request.params.body = 'h_changed';
      emit('body.gone', { body: 'h_one', data: { reason: 'removed' } }); published++;
    },
  }) });
  t.after(() => endpoint.close());
  const c = new Connector({ url: endpoint.url, token }); t.after(() => c.close()); await c.connect();
  const seen = [];
  c.ws.addEventListener('message', e => seen.push(JSON.parse(e.data)));
  const first = await c.act('mc.stop', 'h_one', {}, { id: 'original' });
  await c.next(m => m.method === 'body.gone');
  const replay = await c.act('mc.stop', 'h_other', {}, { id: 'original' });
  await c.next(m => m.method === 'body.gone');
  assert.deepEqual(replay, first); assert.equal(first.result.note, '');
  assert.equal(calls, 1); assert.equal(published, 2);
  assert.deepEqual(seen.map(m => m.id ?? m.method), ['original', 'body.gone', 'original', 'body.gone']);
  assert.deepEqual(c.violations, []);
});

test('replayed publication cleanup failure fences later factories', async t => {
  let creates = 0, hooks = 0;
  const token = 'transport-only-test';
  const endpoint = await startEndpoint({ token, createSession: () => {
    creates++;
    return { close() {}, act: () => ({ status: 'rejected', code: 'unknown_body', note: '', evidence: {} }),
      afterResult() { if (++hooks === 2) throw Object.assign(new Error('replay release failed'), { code: 'cleanup_failed' }); } };
  } });
  t.after(() => endpoint.close().catch(() => {}));
  const a = new Connector({ url: endpoint.url, token }); t.after(() => a.close()); await a.connect();
  await a.act('mc.stop', 'h_one', {}, { id: 'same' });
  await a.act('mc.stop', 'h_one', {}, { id: 'same' });
  await a.whenClosed();
  const b = new Connector({ url: endpoint.url, token }); t.after(() => b.close());
  await b.open(); await b.whenClosed();
  assert.equal(creates, 1);
  await assert.rejects(endpoint.close(), /replay release failed/);
});

test('capacity-denied socket with oversized buffered input cannot crash the process', async t => {
  const token = 'transport-only-test'; let creates = 0;
  const endpoint = await startEndpoint({ token, createSession: () => { creates++; throw new Error('must not create'); } });
  t.after(() => endpoint.close());
  const sockets = []; t.after(() => sockets.forEach(ws => ws.terminate()));
  for (let i = 0; i < 32; i++) {
    const ws = new WebSocket(endpoint.url); sockets.push(ws); await once(ws, 'open');
  }
  const url = new URL(endpoint.url);
  const denied = connect({ host: url.hostname, port: Number(url.port) });
  t.after(() => denied.destroy()); denied.on('error', () => {}); denied.resume();
  const closed = new Promise(resolve => denied.once('close', resolve));
  await once(denied, 'connect');
  const upgrade = Buffer.from('GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: MDEyMzQ1Njc4OWFiY2RlZg==\r\n\r\n');
  const frame = Buffer.alloc(14 + 65_537);
  frame[0] = 0x81; frame[1] = 0xff; frame.writeBigUInt64BE(65_537n, 2);
  // Mask bytes and payload are zero. Upgrade and oversized masked frame are
  // sent together, before waiting for any HTTP response or client open event.
  denied.write(Buffer.concat([upgrade, frame]));
  await closed;
  assert.equal(creates, 0);
});

test('exact Unicode token strings cannot alias through UTF-8 replacement encoding', async t => {
  let creates = 0;
  const token = '\ufffd';
  const endpoint = await startEndpoint({ token, createSession: () => {
    creates++; return { close() {}, act: () => ({ status: 'rejected', code: 'unknown_body', note: '', evidence: {} }) };
  } });
  t.after(() => endpoint.close());
  const c = new Connector({ url: endpoint.url, token }); t.after(() => c.close()); await c.open();
  const response = await c.request('hello', { version: '0.1', token: '\ud800' });
  assert.equal(response.error.data.code, 'unauthorized'); await c.whenClosed(); assert.equal(creates, 0);
  const valid = new Connector({ url: endpoint.url, token }); t.after(() => valid.close());
  await valid.connect(); assert.equal(creates, 1);
});

test('disconnect cancels announcement immediately but replacement still waits for full unwind', { timeout: 2500 }, async t => {
  let cancelAnnouncement, beginClose, finishClose, creates = 0, closes = 0;
  const announceGate = new Promise(resolve => { cancelAnnouncement = resolve; });
  const closing = new Promise(resolve => { beginClose = resolve; });
  const unwind = new Promise(resolve => { finishClose = resolve; });
  const token = 'transport-only-test';
  const endpoint = await startEndpoint({ token, createSession: () => {
    creates++; const first = creates === 1;
    return { act: () => ({ status: 'rejected', code: 'unknown_body', note: '', evidence: {} }),
      async announce() { if (first) await announceGate; },
      async close() { if (first) { closes++; cancelAnnouncement(); beginClose(); await unwind; } },
    };
  } });
  t.after(() => { cancelAnnouncement(); finishClose(); return endpoint.close(); });
  const a = new Connector({ url: endpoint.url, token }); t.after(() => a.close()); await a.connect();
  a.close(); await closing;
  const b = new Connector({ url: endpoint.url, token }); t.after(() => b.close());
  await b.open(); const ready = b.request('hello', { version: '0.1', token });
  assert.equal(creates, 1); assert.equal(closes, 1);
  finishClose(); assert.equal((await ready).result.version, '0.1');
  assert.equal(creates, 2); assert.equal(closes, 1);
});

test('actions are refused until asynchronous announcement succeeds', async t => {
  let release, entered, acts = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const token = 'transport-only-test';
  const endpoint = await startEndpoint({ token, createSession: () => ({
    close() { release(); }, act() { acts++; return { status: 'rejected', code: 'unknown_body', note: '', evidence: {} }; },
    async announce(emit) { entered(); await gate; emit('body.gone', { body: 'h_one', data: { reason: 'removed' } }); },
  }) });
  t.after(() => endpoint.close());
  const c = new Connector({ url: endpoint.url, token }); t.after(() => c.close()); await c.connect(); await started;
  assert.equal((await c.act('mc.stop', 'h_one')).error.data.code, 'bad_message'); assert.equal(acts, 0);
  release(); await c.next(m => m.method === 'body.gone');
  assert.equal((await c.act('mc.stop', 'h_one')).result.code, 'unknown_body'); assert.equal(acts, 1);
});
