// Offline transport proof only: synthetic bytes and credentials, loopback servers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { uploadWorldTape, MAX_WORLD_TAPE_UPLOAD_BYTES } from '../world-tape-upload.mjs';

const bytes = gzipSync(Buffer.from('{"kind":"snapshot","fixture":true}\n'));
const traceId = 'craftmax-offline-fixture';
const credential = 'synthetic-upload-credential';
async function standIn(t, handle = (_req, res) => res.end()) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ method: req.method, url: req.url, headers: req.headers, bytes: Buffer.concat(chunks) });
    handle(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return { calls, config: { enabled: true, baseUrl: `http://127.0.0.1:${server.address().port}`, credential, allowLoopbackHttp: true } };
}
const upload = (config, worldTapeBytes = bytes, options) => uploadWorldTape({ worldTapeBytes, traceId, config }, options);

test('default off and missing credential make zero fetch calls and zero stand-in requests', async t => {
  const s = await standIn(t);
  let calls = 0;
  const fetchImpl = () => { calls++; throw Error('must not fetch'); };
  for (const config of [undefined, {}, { ...s.config, enabled: false }, { ...s.config, enabled: 'true' }, { ...s.config, credential: undefined }, { ...s.config, credential: '' }, { ...s.config, credential: '  ' }]) {
    assert.equal((await upload(config, bytes, { fetchImpl })).status, 'disabled');
    assert.equal((await upload(config)).status, 'disabled');
  }
  assert.equal(calls, 0);
  assert.equal(s.calls.length, 0);
});

test('enabled upload is exactly one raw-binary PUT with canonical metadata', async t => {
  const s = await standIn(t, (_req, res) => { res.statusCode = 201; res.end('untrusted ignored response'); });
  assert.deepEqual(await upload(s.config), { status: 'accepted', httpStatus: 201 });
  assert.equal(s.calls.length, 1);
  const call = s.calls[0], url = new URL(call.url, s.config.baseUrl);
  assert.equal(call.method, 'PUT');
  assert.equal(url.pathname, '/v1/artifacts');
  assert.deepEqual(Object.fromEntries(url.searchParams), { traceId, appId: 'craftmax', name: 'world-replay.jsonl.gz' });
  assert.equal(call.headers.authorization, `Bearer ${credential}`);
  assert.equal(call.headers['content-type'], 'application/gzip');
  assert.equal(call.headers['content-encoding'], undefined);
  assert.deepEqual(call.bytes, bytes);
});

test('25 MiB inclusive cap, oversized payload refused before network', async t => {
  const s = await standIn(t);
  const cap = Buffer.alloc(MAX_WORLD_TAPE_UPLOAD_BYTES, 0xa5);
  assert.equal((await upload(s.config, cap)).status, 'accepted');
  assert.deepEqual(s.calls[0].bytes, cap);
  await assert.rejects(upload(s.config, Buffer.alloc(MAX_WORLD_TAPE_UPLOAD_BYTES + 1)), { code: 'world_tape_too_large' });
  assert.equal(s.calls.length, 1);
});

test('no arbitrary file/string/object/empty payload or invalid trace ID reaches network', async t => {
  const s = await standIn(t);
  for (const payload of ['/private/mind-tape.jsonl.gz', {}, new ArrayBuffer(2), Buffer.alloc(0), null]) {
    await assert.rejects(upload(s.config, payload), { code: 'invalid_world_tape_bytes' });
  }
  for (const id of ['', 'x\nAuthorization: bad', 'x'.repeat(257), null]) {
    await assert.rejects(uploadWorldTape({ config: s.config, worldTapeBytes: bytes, traceId: id }), { code: 'invalid_world_tape_trace_id' });
  }
  assert.equal(s.calls.length, 0);
});

test('non-HTTPS rejected unless explicit literal loopback stand-in; unsafe base URLs refused', async t => {
  const s = await standIn(t);
  for (const baseUrl of ['http://example.com', 'http://localhost:1234', 'ftp://127.0.0.1', 'https://user:secret@example.com', 'https://example.com?token=secret', 'https://example.com/#secret', 'https://example.com/prefix', 'not a URL']) {
    await assert.rejects(upload({ ...s.config, baseUrl }), { code: 'invalid_world_tape_endpoint' });
  }
  await assert.rejects(upload({ ...s.config, allowLoopbackHttp: false }), { code: 'invalid_world_tape_endpoint' });
  assert.equal(s.calls.length, 0);
});

test('deadline is bounded and timeout of an applied request is uncertain without retry', async t => {
  const s = await standIn(t, () => {});
  const start = performance.now();
  await assert.rejects(upload({ ...s.config, timeoutMs: 150 }), { code: 'world_tape_upload_uncertain' });
  assert.ok(performance.now() - start < 2000);
  assert.equal(s.calls.length, 1);
  for (const timeoutMs of [0, -1, Infinity, NaN, 60001, 1.5]) {
    await assert.rejects(upload({ ...s.config, timeoutMs }), { code: 'invalid_world_tape_deadline' });
  }
  assert.equal(s.calls.length, 1);
});

test('all redirect statuses refused with one request and no destination request', async t => {
  const target = await standIn(t);
  for (const status of [301, 302, 303, 307, 308]) {
    const source = await standIn(t, (_req, res) => { res.writeHead(status, { Location: target.config.baseUrl + '/stolen' }); res.end(); });
    await assert.rejects(upload(source.config), { code: 'world_tape_upload_uncertain' });
    assert.equal(source.calls.length, 1);
  }
  assert.equal(target.calls.length, 0);
});

test('HTTP failure, connection loss, reflected body and thrown transport details never escape or retry', async t => {
  const privateBody = 'PRIVATE-WORLD-TAPE-CANARY';
  for (const status of [400, 401, 413, 429, 500, 503]) {
    const s = await standIn(t, (_req, res) => { res.statusCode = status; res.end(`${credential} ${privateBody}`); });
    await assert.rejects(upload(s.config), error => {
      assert.equal(error.code, 'world_tape_upload_uncertain');
      assert.equal(error.cause, undefined);
      assert.ok(!String(error.stack).includes(credential));
      assert.ok(!String(error.stack).includes(privateBody));
      return true;
    });
    assert.equal(s.calls.length, 1);
  }
  const s = await standIn(t, (req) => req.socket.destroy());
  await assert.rejects(upload(s.config), { code: 'world_tape_upload_uncertain' });
  assert.equal(s.calls.length, 1);
  let calls = 0;
  await assert.rejects(upload({ enabled: true, credential, baseUrl: 'https://example.invalid' }, bytes, {
    fetchImpl: async () => { calls++; throw Error(`${credential} ${privateBody}`); },
  }), error => error.code === 'world_tape_upload_uncertain' && !String(error.stack).includes(credential));
  assert.equal(calls, 1);
});

test('deadline also bounds an injected transport that ignores abort', async () => {
  let calls = 0, signal;
  const start = performance.now();
  await assert.rejects(upload({ enabled: true, baseUrl: 'https://example.invalid', credential, timeoutMs: 25 }, bytes, {
    fetchImpl: (_url, init) => { calls++; signal = init.signal; return new Promise(() => {}); },
  }), { code: 'world_tape_upload_uncertain' });
  assert.equal(calls, 1);
  assert.equal(signal.aborted, true);
  assert.ok(performance.now() - start < 1000);
});

test('Uint8Array view sends only its bytes; caller mutation after dispatch cannot change upload', async t => {
  const s = await standIn(t);
  const backing = new Uint8Array([9, 1, 2, 3, 9]);
  const pending = upload(s.config, backing.subarray(1, 4));
  backing.fill(0);
  await pending;
  assert.deepEqual(s.calls[0].bytes, Buffer.from([1, 2, 3]));
});
