import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { startSoftmaxStandIn, TEST_TOKEN } from '../test-support/softmax-stand-in.mjs';

const timeout = { timeout: 5000 };
async function fixture(t, options) {
  const f = await startSoftmaxStandIn(options);
  t.after(() => f.close());
  return f;
}
function peer(t, url, protocols = 'aide.2') {
  const ws = new WebSocket(url, protocols);
  t.after(() => ws.terminate());
  const queue = [];
  const waiting = [];
  ws.on('error', () => {});
  ws.on('message', bytes => {
    const value = JSON.parse(bytes.toString());
    if (waiting.length) waiting.shift()(value); else queue.push(value);
  });
  return {
    ws,
    read: () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiting.push(resolve)),
    send: value => ws.send(JSON.stringify(value)),
  };
}
async function connected(t, f) {
  const p = peer(t, f.relayUrl);
  await once(p.ws, 'open');
  p.send({ auth: { token: TEST_TOKEN } });
  assert.equal((await p.read()).binding.version, '2');
  assert.equal((await p.read()).method, 'aide.presence');
  return p;
}
async function answer(p, method, params = {}, id = method) {
  p.send({ jsonrpc: '2.0', id, method, params });
  for (;;) {
    const frame = await p.read();
    if (frame.id === id && !frame.method) return frame;
  }
}
async function api(f, path, { method = 'GET', body, token = TEST_TOKEN } = {}) {
  return fetch(f.baseUrl + path, { method, headers: {
    ...(token === null ? {} : { authorization: `Bearer ${token}` }),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
}

test('owned HTTP account/workspace shapes, lifecycle and ordered redacted capture', timeout, async t => {
  const f = await fixture(t, { workspace: { provisioning_id: 'ws_fixture', player_id: 'ply_fixture', status: 'stopped' } });
  assert.equal(new URL(f.baseUrl).hostname, '127.0.0.1');
  assert.deepEqual(await (await api(f, '/whoami')).json(), {
    subject_type: 'user', user_email: 'fixture@example.invalid',
  });
  assert.equal((await (await api(f, '/v2/hermes')).json()).status, 'stopped');
  assert.deepEqual(await (await api(f, '/players')).json(), [
    { id: 'ply_fixture', disabled_at: null, is_default: true },
  ]);
  assert.equal((await api(f, '/v2/cogents', { method: 'POST', body: { player_id: 'ply_fixture' } })).status, 200);
  assert.equal((await (await api(f, '/v2/cogents/ply_fixture/hermes/lifecycle', {
    method: 'PUT', body: { desired_state: 'running' },
  })).json()).status, 'running');
  assert.equal((await (await api(f, '/v2/hermes')).json()).status, 'running');
  assert.equal((await api(f, '/whoami', { token: null })).status, 401);
  assert.equal((await api(f, '/whoami', { token: 'different-bearer' })).status, 401);
  const rows = f.requests();
  assert.deepEqual(rows.map(r => r.seq), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(rows[6].authorization, null);
  assert.equal(rows[7].authorization, '[REDACTED]');
  assert.ok(!JSON.stringify(rows).includes(TEST_TOKEN));
  assert.ok(!JSON.stringify(rows).includes('different-bearer'));
  rows[0].path = 'mutated';
  assert.equal(f.requests()[0].path, '/whoami');
});

test('no workspace is a literal null and invalid/unknown HTTP requests are bounded failures', timeout, async t => {
  const f = await fixture(t, { workspace: null });
  assert.equal(await (await api(f, '/v2/hermes')).json(), null);
  assert.equal((await api(f, '/unknown')).status, 404);
  assert.equal((await api(f, '/v2/cogents', { method: 'POST', body: {} })).status, 400);
  assert.equal((await fetch(f.baseUrl + '/v2/cogents', { method: 'POST',
    headers: { authorization: `Bearer ${TEST_TOKEN}` }, body: '{' })).status, 400);
  // A separate stopped workspace verifies rejected lifecycle has no mutation.
  const g = await fixture(t, { workspace: { provisioning_id: 'ws_fixture', player_id: 'ply_fixture', status: 'stopped' } });
  assert.equal((await api(g, '/v2/cogents/ply_fixture/hermes/lifecycle', { method: 'PUT', body: {} })).status, 400);
  assert.equal((await (await api(g, '/v2/hermes')).json()).status, 'stopped');
});

test('real AIDE handshake, hello, scripted replies, history, cancel and unsupported', timeout, async t => {
  const f = await fixture(t, { script: { replies: ['fixture reply'] } });
  const p = await connected(t, f);
  assert.deepEqual((await answer(p, 'hello', { app: { id: 'fixture' }, sensors: [], actuators: [] })).result,
    { chat: { thread: 'fixture-thread', last_seq: 0, busy: false } });
  const sent = await answer(p, 'chat.send', { text: 'hello' }, 'send-1');
  assert.deepEqual(sent.result, { thread: 'fixture-thread', seq: 1 });
  const history = (await answer(p, 'chat.history')).result;
  assert.deepEqual(history.messages.map(m => [m.seq, m.role, m.text]), [
    [1, 'user', 'hello'], [2, 'cogent', 'fixture reply'],
  ]);
  assert.equal(history.busy, false);
  assert.equal(history.more, false);
  assert.equal((await answer(p, 'chat.history', { limit: 1 })).result.more, true);
  assert.deepEqual((await answer(p, 'chat.history', { after_seq: 1 })).result.messages, history.messages.slice(1));
  assert.deepEqual((await answer(p, 'chat.cancel')).result, { cancelled: true });
  assert.equal((await answer(p, 'unknown')).error.data.code, 'unsupported');
  assert.equal((await answer(p, 'chat.send', { text: 3 })).error.data.code, 'invalid');
  assert.deepEqual(f.requests().slice(0, 3).map(r => r.kind), ['upgrade', 'auth', 'frame']);
  assert.equal(f.requests()[0].authorization, null);
});

for (const kind of ['starting', 'paused', 'gone', 'forbidden', 'unavailable']) {
  test(`scripted ${kind} refusal exhausts exactly once`, timeout, async t => {
    const f = await fixture(t, { script: { refusals: 1, refuse_as: kind } });
    const p = await connected(t, f);
    assert.equal((await answer(p, 'hello')).error.data.code, kind);
    assert.ok((await answer(p, 'hello')).result.chat);
  });
}

test('lost send leaves committed history and same-id resend does not duplicate reply', timeout, async t => {
  const f = await fixture(t, { script: { lost_sends: 1, replies: ['only once', 'unused'] } });
  const p = await connected(t, f);
  const closed = new Promise(resolve => p.ws.once('close', resolve));
  p.send({ jsonrpc: '2.0', id: 'stable-id', method: 'chat.send', params: { text: 'once' } });
  await closed;
  const q = await connected(t, f);
  assert.equal((await answer(q, 'hello')).result.chat.last_seq, 2);
  assert.equal((await answer(q, 'chat.send', { text: 'once' }, 'stable-id')).result.seq, 1);
  assert.equal((await answer(q, 'chat.history')).result.messages.length, 2);
});

test('bad gateway applies to upgrades, then recovers without external requests', timeout, async t => {
  const f = await fixture(t, { script: { bad_gateways: 1 } });
  const p = peer(t, f.relayUrl);
  const status = await new Promise(resolve => p.ws.once('unexpected-response', (_, response) => {
    resolve(response.statusCode); response.resume(); p.ws.terminate();
  }));
  assert.equal(status, 502);
  await connected(t, f);
  assert.deepEqual(f.requests().map(r => r.kind), ['upgrade', 'upgrade', 'auth']);
});

test('refuse_credential refuses HTTP and websocket auth without capturing credentials', timeout, async t => {
  const f = await fixture(t, { script: { refuse_credential: true } });
  assert.equal((await api(f, '/whoami')).status, 401);
  const p = peer(t, f.relayUrl);
  await once(p.ws, 'open');
  const closed = once(p.ws, 'close');
  p.send({ auth: { token: TEST_TOKEN } });
  assert.equal((await closed)[0], 1008);
  assert.ok(!JSON.stringify(f.requests()).includes(TEST_TOKEN));
});

test('missing, malformed and incorrect first credential frames close with 1008', timeout, async t => {
  const f = await fixture(t, { authTimeoutMs: 30 });
  for (const frame of [undefined, { auth: { token: 'secret-other' } }, { method: 'hello' }, null]) {
    const p = peer(t, f.relayUrl);
    await once(p.ws, 'open');
    const closed = once(p.ws, 'close');
    if (frame !== undefined) p.send(frame);
    assert.equal((await closed)[0], 1008);
  }
  assert.ok(!JSON.stringify(f.requests()).includes('secret-other'));
});

test('upgrade requires exact route/protocol and rejects credential headers', timeout, async t => {
  const f = await fixture(t);
  for (const [url, protocol, headers] of [
    [f.relayUrl, 'wrong', {}], [f.relayUrl + '?token=secret-query', 'aide.2', {}],
    [f.relayUrl, 'aide.2', { authorization: 'Bearer secret-header' }],
  ]) {
    const ws = new WebSocket(url, protocol, { headers });
    ws.on('error', () => {});
    t.after(() => ws.terminate());
    const status = await new Promise(resolve => ws.once('unexpected-response', (_, response) => {
      resolve(response.statusCode); response.resume(); ws.terminate();
    }));
    assert.equal(status, 400);
  }
  assert.ok(!JSON.stringify(f.requests()).includes('secret-query'));
  assert.ok(!JSON.stringify(f.requests()).includes('secret-header'));
});

test('capture bounds, redaction and snapshots survive ordinary frames and auth-shaped repeats', timeout, async t => {
  const f = await fixture(t, { captureLimit: 3, captureBytes: 128 });
  const p = await connected(t, f);
  await answer(p, 'hello');
  await answer(p, 'chat.send', { text: `Bearer accidental-secret ${TEST_TOKEN}` });
  p.send({ auth: { token: 'extra-secret' } });
  await answer(p, 'chat.send', { text: 'x'.repeat(1000) }, 'long');
  const rows = f.requests();
  assert.equal(rows.length, 3);
  assert.ok(f.droppedRequests >= 3);
  assert.ok(rows.at(-1).truncated);
  assert.ok(JSON.stringify(rows).length < 1000);
  assert.ok(!JSON.stringify(rows).includes('accidental-secret'));
  assert.ok(!JSON.stringify(rows).includes('extra-secret'));
  assert.ok(!JSON.stringify(rows).includes(TEST_TOKEN));
  assert.deepEqual(rows.map(r => r.seq), [4, 5, 6]);
});

test('teardown is idempotent with authenticated, unauthenticated and incomplete HTTP sockets', timeout, async t => {
  const f = await fixture(t);
  const p = await connected(t, f);
  const q = peer(t, f.relayUrl);
  await once(q.ws, 'open');
  const raw = net.connect(new URL(f.baseUrl).port, '127.0.0.1');
  raw.on('error', () => {});
  await once(raw, 'connect');
  raw.write('POST /v2/cogents HTTP/1.1\r\nHost: localhost\r\nContent-Length: 500\r\n\r\n{');
  const closed = [p.ws, q.ws, raw].map(socket => new Promise(resolve => socket.once('close', resolve)));
  const first = f.close();
  assert.equal(first, f.close());
  await first;
  await Promise.all(closed);
  await assert.rejects(fetch(f.baseUrl + '/whoami'));
});

test('binary, oversized frames and oversized HTTP bodies fail with bounded cleanup', timeout, async t => {
  const f = await fixture(t);
  const p = await connected(t, f);
  const binaryClosed = once(p.ws, 'close');
  p.ws.send(Buffer.from('binary'));
  assert.equal((await binaryClosed)[0], 1003);
  const q = await connected(t, f);
  const largeClosed = once(q.ws, 'close');
  q.ws.send('x'.repeat(1024 * 1024 + 1));
  assert.equal((await largeClosed)[0], 1009);
  assert.equal((await api(f, '/v2/cogents', { method: 'POST', body: { text: 'x'.repeat(70000) } })).status, 413);
});

test('zero capture does not retain requests and provisioning returns a workspace', timeout, async t => {
  const f = await fixture(t, { captureLimit: 0, workspace: null });
  assert.equal((await api(f, '/v2/cogents', { method: 'POST', body: { player_id: 'ply_fixture' } })).status, 200);
  const created = await (await api(f, '/v2/cogents/ply_fixture/hermes', { method: 'PUT', body: {} })).json();
  assert.equal(created.provisioning_id, 'ws_fixture');
  assert.equal((await (await api(f, '/v2/hermes')).json()).status, 'running');
  assert.deepEqual(f.requests(), []);
  assert.equal(f.droppedRequests, 3);
});

test('invalid scripts reject before binding a listener', timeout, async () => {
  for (const options of [
    { script: { lost_sends: -1 } }, { script: { bad_gateways: 0.5 } },
    { script: { refusals: Infinity } }, { script: { refuse_as: 'invented' } },
    { script: { replies: [null] } }, { captureLimit: -1 }, { captureBytes: 1 }, { authTimeoutMs: 0 },
  ]) await assert.rejects(startSoftmaxStandIn(options), TypeError);
});
