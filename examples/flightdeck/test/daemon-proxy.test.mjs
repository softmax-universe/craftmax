import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { launch } from '../run.mjs';
import { CogletDaemon } from '../coglet-host.mjs';
import { daemonHandler } from '../coglet-router.mjs';

async function fixture(t, customHandler, timeoutMs) {
  const requests = [];
  const daemon = createServer(async (req, res) => {
    if (customHandler) return customHandler(req, res, requests);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    requests.push({ path: req.url, method: req.method, headers: req.headers, body });
    res.writeHead(202, { 'content-type': 'application/json', 'set-cookie': 'secret=1' });
    res.end(JSON.stringify({ accepted: true, hash: createHash('sha256').update(body).digest('hex') }));
  });
  await once(daemon.listen(0, '127.0.0.1'), 'listening');
  const endpoint = `http://127.0.0.1:${daemon.address().port}`;
  let ui;
  if (timeoutMs === undefined) {
    ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
  } else {
    let handler;
    const server = createServer((req, res) => void handler(req, res));
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    handler = daemonHandler(new CogletDaemon(endpoint, { timeoutMs }), { origin, html: '' });
    ui = { origin, close: () => {
      server.closeAllConnections();
      return new Promise(resolve => server.close(resolve));
    } };
  }
  t.after(async () => { await ui.close(); daemon.closeAllConnections(); await new Promise(resolve => daemon.close(resolve)); });
  return { ...ui, endpoint, requests };
}

test('proxy forwards only declared routes and methods; every voice route is 404', async t => {
  const ui = await fixture(t);
  const headers = { 'content-type': 'application/json; charset=utf-8', cookie: 'private', authorization: 'Bearer private',
    'last-event-id': '999', 'x-craftmax-unknown': 'private', 'x-craftmax-voice-turn': 'dropped', origin: ui.origin };
  for (const path of ['/api/helper', '/api/chat', '/api/command']) {
    const body = '{ "text": "unchanged ☃" }';
    const response = await fetch(ui.origin + path, { method: 'POST', headers, body });
    assert.equal(response.status, 202); assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(ui.requests.at(-1).body.toString(), body);
  }
  assert.equal((await fetch(ui.origin + '/api/overview')).status, 202);
  const request = ui.requests[0];
  assert.equal(request.headers['content-type'], headers['content-type']);
  for (const name of ['origin', 'cookie', 'authorization', 'last-event-id', 'x-craftmax-unknown', 'x-craftmax-voice-turn']) assert.equal(request.headers[name], undefined);
  assert.equal(request.headers.host, new URL(ui.endpoint).host);
  const count = ui.requests.length;
  for (const [path, method, type, status] of [
    ['/api/helper', 'GET', null, 404], ['/api/overview', 'POST', 'application/json', 404],
    ['/api/chat', 'POST', 'application/jsonp', 415]
  ]) assert.equal((await fetch(ui.origin + path, { method, headers: type ? { 'content-type': type } : {} })).status, status);
  for (const path of ['/api/voice/pcm', '/api/voice/stt', '/api/voice/tts', '/api/voice/hud'])
    for (const method of ['GET', 'POST'])
      assert.equal((await fetch(ui.origin + path, { method, headers: method === 'POST' ? { 'content-type': 'application/json' } : {}, body: method === 'POST' ? '{}' : undefined })).status, 404, `${method} ${path}`);
  assert.equal((await fetch(ui.origin + '/api/stream?turn_id=x')).status, 400);
  assert.equal((await fetch(ui.origin + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', origin: ui.origin }, body: '{"text":"x","turn_id":"t"}' })).status, 400);
  assert.equal((await fetch(ui.origin + '/api/helper', { method: 'POST', headers: { ...headers, origin: 'https://foreign.test' }, body: '{}' })).status, 403);
  assert.equal(ui.requests.length, count);
});

test('daemon transport enforces method allowlist, rejects voice routes and strips private headers', async t => {
  const ui = await fixture(t), client = new CogletDaemon(ui.endpoint);
  assert.throws(() => client.request('/api/helper'), /Unsupported/);
  assert.throws(() => client.request('/api/overview', { method: 'POST' }), /Unsupported/);
  for (const path of ['/api/voice/pcm', '/api/voice/stt', '/api/voice/tts', '/api/voice/hud'])
    assert.throws(() => client.request(path, { method: 'POST', body: Buffer.from('{}') }), /Unsupported/);
  const response = await client.request('/api/chat', { method: 'POST', body: Buffer.from('{}'), headers: {
    authorization: 'secret', cookie: 'secret', host: 'evil.test', 'content-length': '10000',
    'content-type': 'application/json', 'x-craftmax-voice-turn': 'safe'
  } });
  response.resume(); await once(response, 'end');
  assert.equal(ui.requests[0].headers.authorization, undefined);
  assert.equal(ui.requests[0].headers.cookie, undefined);
  assert.equal(ui.requests[0].headers['content-length'], '2');
  assert.equal(ui.requests[0].headers['x-craftmax-voice-turn'], undefined);
});

test('settings proxy preserves JSON, enforces 8192-byte cap, media and same origin before forwarding', async t => {
  const ui = await fixture(t);
  assert.equal((await fetch(ui.origin + '/api/settings')).status, 202);
  const body = JSON.stringify({ planner_model: 'a'.repeat(8172) });
  assert.equal(Buffer.byteLength(body), 8192);
  const headers = { 'content-type': 'application/json', origin: ui.origin };
  assert.equal((await fetch(ui.origin + '/api/settings', { method: 'POST', headers, body })).status, 202);
  assert.equal(ui.requests[1].body.toString(), body);
  assert.equal(ui.requests[1].headers.origin, undefined);
  assert.equal((await fetch(ui.origin + '/api/settings', { method: 'POST', headers, body: body + ' ' })).status, 413);
  assert.equal((await fetch(ui.origin + '/api/settings', { method: 'POST', headers: { ...headers, 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await fetch(ui.origin + '/api/settings', { method: 'POST', headers: { ...headers, origin: 'https://foreign.test' }, body: '{}' })).status, 403);
  assert.equal((await fetch(ui.origin + '/api/settings', { headers: { origin: 'https://foreign.test' } })).status, 403);
  assert.equal((await fetch(ui.origin + '/api/settings', { method: 'PUT', headers, body: '{}' })).status, 404);
  assert.equal(ui.requests.length, 2);
});
