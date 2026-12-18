import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { launch } from '../run.mjs';
import { CogletDaemon } from '../coglet-host.mjs';

async function fixture(t, customHandler) {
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
  const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
  t.after(async () => { await ui.close(); daemon.closeAllConnections(); await new Promise(resolve => daemon.close(resolve)); });
  return { ...ui, endpoint, requests };
}

test('proxy forwards only declared routes, methods, media and voice timing headers', async t => {
  const ui = await fixture(t);
  const headers = { 'content-type': 'application/json; charset=utf-8', 'x-craftmax-voice-turn': 'turn-17',
    'x-craftmax-ptt-press': '123', 'x-craftmax-ptt-release': '456', cookie: 'private', authorization: 'Bearer private',
    'last-event-id': '999', 'x-craftmax-unknown': 'private', origin: ui.origin };
  for (const path of ['/api/helper', '/api/voice/hud', '/api/chat', '/api/command']) {
    const body = '{ "text": "unchanged ☃" }';
    const response = await fetch(ui.origin + path, { method: 'POST', headers, body });
    assert.equal(response.status, 202); assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(ui.requests.at(-1).body.toString(), body);
  }
  assert.equal((await fetch(ui.origin + '/api/overview')).status, 202);
  const request = ui.requests[0];
  for (const name of ['content-type', 'x-craftmax-voice-turn', 'x-craftmax-ptt-press', 'x-craftmax-ptt-release']) assert.equal(request.headers[name], headers[name]);
  for (const name of ['origin', 'cookie', 'authorization', 'last-event-id', 'x-craftmax-unknown']) assert.equal(request.headers[name], undefined);
  assert.equal(request.headers.host, new URL(ui.endpoint).host);
  const count = ui.requests.length;
  for (const [path, method, type, status] of [
    ['/api/helper', 'GET', null, 404], ['/api/overview', 'POST', 'application/json', 404],
    ['/api/voice/stt', 'POST', 'application/json', 415], ['/api/chat', 'POST', 'application/jsonp', 415],
    ['/api/voice/pcm', 'POST', 'application/json', 415]
  ]) assert.equal((await fetch(ui.origin + path, { method, headers: type ? { 'content-type': type } : {} })).status, status);
  assert.equal((await fetch(ui.origin + '/api/helper', { method: 'POST', headers: { ...headers, origin: 'https://foreign.test' }, body: '{}' })).status, 403);
  assert.equal(ui.requests.length, count);
});

test('WAV proxy is byte preserving up to exact 24MB bound and rejects overflow before upstream', async t => {
  const ui = await fixture(t);
  const wav = Buffer.alloc(24_000_000, 0xff);
  wav.write('RIFF'); wav.write('WAVE', 8); wav[44] = 0; wav[45] = 0x80;
  const response = await fetch(ui.origin + '/api/voice/stt', { method: 'POST', headers: {
    'content-type': 'audio/wav', 'x-craftmax-voice-turn': 'wav-turn'
  }, body: wav });
  assert.equal(response.status, 202);
  assert.equal((await response.json()).hash, createHash('sha256').update(wav).digest('hex'));
  assert.deepEqual(ui.requests[0].body, wav);
  assert.equal(ui.requests[0].headers['content-type'], 'audio/wav');
  assert.equal(ui.requests[0].headers['content-length'], String(wav.length));
  assert.equal(ui.requests[0].headers['x-craftmax-voice-turn'], 'wav-turn');
  const oversized = await fetch(ui.origin + '/api/voice/stt', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: Buffer.alloc(24_000_001) });
  assert.equal(oversized.status, 413); assert.equal(ui.requests.length, 1);
});

test('daemon transport enforces method allowlist and independently strips private headers', async t => {
  const ui = await fixture(t), client = new CogletDaemon(ui.endpoint);
  assert.throws(() => client.request('/api/helper'), /Unsupported/);
  assert.throws(() => client.request('/api/overview', { method: 'POST' }), /Unsupported/);
  const response = await client.request('/api/chat', { method: 'POST', body: Buffer.from('{}'), headers: {
    authorization: 'secret', cookie: 'secret', host: 'evil.test', 'content-length': '10000',
    'content-type': 'application/json', 'x-craftmax-voice-turn': 'safe'
  } });
  response.resume(); await once(response, 'end');
  assert.equal(ui.requests[0].headers.authorization, undefined);
  assert.equal(ui.requests[0].headers.cookie, undefined);
  assert.equal(ui.requests[0].headers['content-length'], '2');
  assert.equal(ui.requests[0].headers['x-craftmax-voice-turn'], 'safe');
});

test('PCM proxy streams NDJSON partials live before request body completes', async t => {
  const ui = await fixture(t, async (req, res) => {
    assert.equal(req.url, '/api/voice/pcm');
    assert.equal(req.headers['content-type'], 'application/x-ndjson');
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
    res.write('{"type":"partial","text":"hello"}\n');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.write(JSON.stringify({ type: 'result', text: 'hello world', accepted: true, bytes: Buffer.concat(chunks).length }) + '\n');
    res.end();
  });
  const ndjson = '{"type":"audio","audio":"AQID"}\n{"type":"commit"}\n';
  const response = await fetch(ui.origin + '/api/voice/pcm', {
    method: 'POST',
    headers: { 'content-type': 'application/x-ndjson', 'x-craftmax-voice-turn': 'pcm-turn' },
    body: ndjson,
  });
  assert.equal(response.status, 200);
  const lines = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(lines, [
    { type: 'partial', text: 'hello' },
    { type: 'result', text: 'hello world', accepted: true, bytes: Buffer.byteLength(ndjson) },
  ]);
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

test('TTS proxy streams raw PCM before EOF and enforces JSON, origin and body bounds', async t => {
  let finish;
  const ui = await fixture(t, async (req, res, requests) => {
    assert.equal(req.url, '/api/voice/tts');
    let body = ''; for await (const c of req) body += c;
    requests.push({body, headers:req.headers});
    res.writeHead(200, {'content-type':'audio/pcm;rate=24000;channels=1;format=s16le', 'set-cookie':'private=1'});
    res.write(Buffer.from([0,128,255,127]));
    finish = () => res.end(Buffer.from([1,0]));
  });
  const headers = {'content-type':'application/json', authorization:'private'};
  const body = '{ "text": "hello", "format": "pcm" }';
  const response = await fetch(ui.origin+'/api/voice/tts', {method:'POST',headers,body});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'audio/pcm;rate=24000;channels=1;format=s16le');
  assert.equal(response.headers.get('x-accel-buffering'),'no');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('set-cookie'),null);
  const reader = response.body.getReader();
  assert.deepEqual(Buffer.from((await reader.read()).value),Buffer.from([0,128,255,127]));
  finish();
  assert.deepEqual(Buffer.from((await reader.read()).value),Buffer.from([1,0]));
  assert.equal((await reader.read()).done,true);
  assert.equal(ui.requests[0].body,body);
  assert.equal(ui.requests[0].headers.authorization,undefined);
  for (const [extra, raw, status] of [
    [{'content-type':'application/jsonp'},'{}',415],
    [{origin:'https://foreign.invalid'},'{}',403],
    [{},' '.repeat(32769),413],
  ]) assert.equal((await fetch(ui.origin+'/api/voice/tts',{method:'POST',headers:{...headers,...extra},body:raw})).status,status);
  assert.equal(ui.requests.length,1);
});
