// Conformance suite: connection. The hello handshake, framing errors, replacement and liveness,
// against a live adapter (docs/demo/wire.md). Every adapter message is checked against spec/v0.1/.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { networkSocket } from '../src/transport.mjs';
import { Connector, endpointConfig } from '../test-support/fixture-client.mjs';
import { rawConnect, rawSend, rawClosed } from '../src/rawws.mjs';
import { VERSION, codes } from '../src/schema.mjs';

const cfgFile = process.env.CRAFTMAX_CONFIG;
const ep = endpointConfig(cfgFile ? JSON.parse(readFileSync(cfgFile, 'utf8')) : {});
const open = [];
const client = (opts = {}) => {
  const c = new Connector({ ...ep, ...opts });
  open.push(c);
  return c;
};
after(() => open.forEach((c) => c.close()));

const errCode = (r) => r.error?.data?.code;
const closeCode = (name) => codes.jsonrpc_errors.find((e) => e.data_code === name).close;
const action = (id, method = 'mc.stop', params = { body: 'h_nobody', deadline_s: 5, args: {} }) =>
  ({ jsonrpc: '2.0', id, method, params });

test('hello answers the version, the server name and the limits', async () => {
  const c = client();
  const r = await c.connect();
  assert.equal(r.version, VERSION);
  assert.match(r.server, /^.{1,64}$/);
  assert.ok(r.limits.deadline_s_max >= 1 && r.limits.deadline_s_max <= 60);
  assert.deepEqual(c.violations, []);
  c.close();
});

test('a wrong credential is refused before application access', async t => {
  if (ep.token === undefined) {
    const dir = mkdtempSync(join(tmpdir(), 'craftmax-untrusted-client-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const cert = join(dir,'wrong.pem'), key = join(dir,'wrong.key');
    const generated = spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes',
      '-keyout',key,'-out',cert,'-days','1','-subj','/CN=Untrusted client'],{stdio:'ignore'});
    assert.equal(generated.status,0);
    const socket = networkSocket(ep.url,{...ep.tls,cert:readFileSync(cert),key:readFileSync(key)});
    t.after(()=>socket.terminate());
    let messages=0; socket.on('message',()=>messages++); socket.on('error',()=>{});
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('untrusted client was not refused')),5000);
      socket.once('close',()=>{clearTimeout(timeout);resolve();});
      socket.once('open',()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:'untrusted',method:'hello',params:{version:VERSION}})));
    });
    assert.equal(messages,0,'TLS must refuse the certificate before reading/responding to hello');
    return;
  }
  const c = client();
  await c.open();
  const r = await c.request('hello', { version: VERSION, token: 'not-the-token' });
  assert.equal(errCode(r), 'unauthorized');
  assert.equal(r.error.code, -32001);
  assert.equal((await c.whenClosed()).code, closeCode('unauthorized'));
});

test('an unsupported version is refused and the adapter closes 4002', async () => {
  const c = client();
  await c.open();
  const r = await c.request('hello', { version: '9.9', token: ep.token });
  assert.equal(errCode(r), 'unsupported_version');
  assert.equal((await c.whenClosed()).code, closeCode('unsupported_version'));
});

test('a request before hello is bad_message and the connection stays open', async () => {
  const c = client();
  await c.open();
  c.ops.set('early-1', 'mc.stop');
  c.sendRaw(action('early-1'));
  const r = await c.next((m) => m.id === 'early-1');
  assert.equal(errCode(r), 'bad_message');
  assert.equal(c.closed, null);
  await c.request('hello', { version: VERSION, token: ep.token });
  c.close();
});

test('malformed messages get protocol errors and the connection stays open', async () => {
  const c = client();
  await c.connect();
  const cases = [
    ['not json', 'parse_error', null],
    ['[]', 'bad_message', null],
    ['42', 'bad_message', null],
    [JSON.stringify({ jsonrpc: '2.0', id: 'f-1', method: 'mc.stop', params: {}, extra: 1 }), 'bad_message', 'f-1'],
    [JSON.stringify({ jsonrpc: '1.0', id: 'f-2', method: 'mc.stop', params: {} }), 'bad_message', 'f-2'],
    [JSON.stringify(action('f-3', 'mc.dance', {})), 'unknown_op', 'f-3'],
    [JSON.stringify(action('f-4', 'mc.stop', { body: 'h_1', deadline_s: 5, args: { why: 1 } })), 'bad_args', 'f-4'],
    [JSON.stringify(action('f-5', 'mc.stop', { body: 'h_1', deadline_s: 61, args: {} })), 'bad_args', 'f-5'],
    [JSON.stringify(action('f-6', 'mc.stop', { body: 'h_1', deadline_s: 5, args: {}, extra: true })), 'bad_args', 'f-6'],
  ];
  for (const [text, code, id] of cases) {
    c.sendRaw(text);
    const r = await c.next((m) => 'error' in m);
    assert.equal(errCode(r), code, text);
    assert.equal(r.id, id, text);
  }
  assert.equal(c.closed, null);
  assert.deepEqual(c.violations, []);
  c.close();
});

test('every action gets one result and a resent id gets the same result', async () => {
  const c = client();
  await c.connect();
  // No helper is announced yet (slice 3), so the action is judged and rejected: one result, stored by id.
  const first = await c.act('mc.stop', 'h_nobody', {}, { id: 'once-1', deadline_s: 5 });
  assert.equal(first.result.status, 'rejected');
  assert.equal(first.result.code, 'unknown_body');
  const again = await c.act('mc.stop', 'h_nobody', {}, { id: 'once-1', deadline_s: 5 });
  assert.deepEqual(again, first);
  await assert.rejects(c.next((m) => m.id === 'once-1', { timeoutMs: 500 }), /no matching message/);
  assert.deepEqual(c.violations, []);
  c.close();
});

test('a second hello replaces the first connection with 4003', async () => {
  const a = client();
  await a.connect();
  const b = client();
  await b.connect();
  assert.equal(codes.close_codes['4003'], 'replaced');
  assert.equal((await a.whenClosed()).code, 4003);
  const r = await b.act('mc.stop', 'h_nobody', {}, { deadline_s: 5 });
  assert.equal(r.result.code, 'unknown_body');
  b.close();
});

test('a frame over 64 KB closes the connection', async () => {
  const c = client();
  await c.connect();
  c.sendRaw(JSON.stringify(action('big-1', 'mc.stop', { body: 'h_1', deadline_s: 5, args: { pad: 'x'.repeat(70_000) } })));
  const { code } = await c.whenClosed();
  assert.equal(code, 1009);
});

test('a runtime that stops answering pings is dropped within 30 s plus a ping', { timeout: 60_000 }, async () => {
  const raw = await rawConnect(ep.url, ep.tls);
  rawSend(raw, JSON.stringify({ jsonrpc: '2.0', id: 'h-silent', method: 'hello', params: { version: VERSION, token: ep.token } }));
  const t0 = Date.now();
  // Never answer a ping: the adapter must give up on us.
  await rawClosed(raw, 45_000);
  const s = (Date.now() - t0) / 1000;
  assert.ok(s >= 25, `dropped after ${s} s, before the 30 s silence`);
});
