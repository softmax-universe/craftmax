import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { once, EventEmitter } from 'node:events';
import { TlsSocket } from '../src/transport.mjs';
import { spawnSync } from 'node:child_process';
import { validateTransport, schemas } from '../src/schema.mjs';
import { endpointConfig } from '../src/client.mjs';
async function localTls(t, onPeer, {
  host = '127.0.0.1', san = 'DNS:localhost,IP:127.0.0.1', waitForOpen = true,
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'craftmax-transport-'));
  const generated = spawnSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes',
    '-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem'),'-days','1','-subj','/CN=localhost',
    '-addext',`subjectAltName=${san}`], {stdio:'ignore'});
  assert.equal(generated.status,0);
  const cert = readFileSync(join(dir,'cert.pem')), key = readFileSync(join(dir,'key.pem'));
  const peers = new Set();
  const server = tls.createServer({cert,key,allowHalfOpen:true}, peer => {
    peer.on('error',()=>{}); onPeer(peer);
  });
  server.on('connection', peer => { peers.add(peer); peer.on('close',()=>peers.delete(peer)); });
  let socket;
  t.after(async()=>{
    socket?.terminate(); for(const peer of peers) peer.destroy();
    if (server.listening) await new Promise(resolve=>server.close(resolve));
    rmSync(dir,{recursive:true,force:true});
  });
  try {
    await new Promise((resolve, reject)=>{
      server.once('error', reject); server.listen(0,host,resolve);
    });
  } catch (error) {
    if (host === '::1' && ['EAFNOSUPPORT','EADDRNOTAVAIL','EPROTONOSUPPORT'].includes(error.code)) {
      t.skip(`IPv6 loopback unavailable: ${error.code}`); return;
    }
    throw error;
  }
  const address = host.includes(':') ? `[${host}]` : host;
  socket = new TlsSocket(`tls://${address}:${server.address().port}`,{ca:cert});
  socket.on('error',()=>{});
  if (waitForOpen) await once(socket,'open');
  return socket;
}

test('TLS connection options normalize only IPv6 brackets and preserve SNI policy', t => {
  const calls = [];
  t.mock.method(tls, 'connect', options => {
    calls.push(options);
    const peer = new EventEmitter();
    peer.setTimeout = () => peer;
    return peer;
  });
  for (const [hostname, host, servername] of [
    ['[::1]', '::1', undefined],
    ['[2001:db8::1]', '2001:db8::1', undefined],
    ['127.0.0.1', '127.0.0.1', undefined],
    ['adapter.example', 'adapter.example', 'adapter.example'],
  ]) {
    new TlsSocket(`tls://${hostname}:1234`, {rejectUnauthorized:false});
    assert.deepEqual(calls.at(-1), {host, port:1234, servername, rejectUnauthorized:true});
    new TlsSocket(`tls://${hostname}:1234`, {servername:'certificate.example'});
    assert.equal(calls.at(-1).host, host);
    assert.equal(calls.at(-1).servername, 'certificate.example');
    assert.equal(calls.at(-1).rejectUnauthorized, true);
  }
});

test('TLS IPv6 literal opens with matching IP SAN and exchanges NDJSON', {timeout:10000}, async t => {
  let received = '';
  const socket = await localTls(t, peer => {
    assert.equal(peer.servername, false, 'IP endpoints must not send DNS SNI');
    peer.on('data', chunk => {
      received += chunk.toString();
      if (received.endsWith('\n')) peer.write(received);
    });
  }, {host:'::1', san:'IP:::1'});
  if (!socket) return; // The fixture explicitly marks unavailable IPv6 as skipped.
  const record = '{"jsonrpc":"2.0","id":1,"result":{"ok":true}}';
  const message = once(socket, 'message');
  socket.send(record);
  assert.equal((await message)[0].toString(), record);
  assert.equal(received, record + '\n');
});

test('TLS IPv6 literal rejects a trusted certificate without matching IP SAN', {timeout:10000}, async t => {
  const socket = await localTls(t, () => {}, {
    host:'::1', san:'DNS:localhost,IP:127.0.0.1', waitForOpen:false,
  });
  if (!socket) return;
  let opened = false;
  socket.on('open', () => { opened = true; });
  const [error] = await once(socket, 'error');
  assert.equal(error.code, 'ERR_TLS_CERT_ALTNAME_INVALID');
  assert.equal(opened, false);
});

const examples = JSON.parse(readFileSync(new URL('../../spec/v0.1/transport/examples.json', import.meta.url)));

test('TLS framing controls use the shared strict schema, separate from helper events', () => {
  assert.ok(schemas.has('transport/control.json'));
  for (const msg of examples.valid) {
    const direction = msg.method === 'transport.pong' ? 'to_adapter' : 'to_runtime';
    assert.equal(validateTransport(msg, direction).ok, true);
    assert.equal(validateTransport(msg, direction === 'to_adapter' ? 'to_runtime' : 'to_adapter').ok, false);
  }
  for (const msg of examples.invalid) assert.equal(validateTransport(msg, 'to_runtime').ok, false);
});

test('TLS controls reject unknown, oversized, fractional, null and array payloads', () => {
  for (const msg of [null, [], {},
    {jsonrpc:'2.0',method:'transport.unknown',params:{}},
    {jsonrpc:'2.0',method:'transport.close',params:{code:5000}},
    {jsonrpc:'2.0',method:'transport.close',params:{code:1000.5}},
    {jsonrpc:'2.0',method:'transport.ping',params:[]},
  ]) assert.equal(validateTransport(msg, 'to_runtime').ok, false);
});

test('mTLS endpoint configuration never reads a bearer file and refuses plaintext mTLS', t => {
  const saved = {...process.env};
  t.after(() => { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env,saved); });
  for (const key of ['CRAFTMAX_PROXY_URL','ADAPTER_CA_FILE','ADAPTER_CERT_FILE','ADAPTER_KEY_FILE']) delete process.env[key];
  process.env.ADAPTER_AUTH = 'mtls';
  process.env.CRAFTMAX_TRANSPORT = 'tls';
  process.env.ADAPTER_TOKEN_FILE = '/does-not-exist';
  const ep = endpointConfig();
  assert.equal(ep.token, undefined); assert.match(ep.url,/^tls:/);
  process.env.CRAFTMAX_TRANSPORT = 'ws';
  assert.throws(() => endpointConfig(), /invalid auth/);
  process.env.CRAFTMAX_TRANSPORT = 'insecure';
  assert.throws(() => endpointConfig(), /unknown transport/);
});

test('conformance runner accepts each transport and rejects misspelled transport before network access', () => {
  const runner = new URL('../conformance/run.mjs', import.meta.url);
  for (const transport of ['ws','wss','tls']) {
    const result = spawnSync(process.execPath,[runner.pathname,'--transport',transport,'--plan'],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
  }
  const bad = spawnSync(process.execPath,[runner.pathname,'--transport','tcp','--plan'],{encoding:'utf8'});
  assert.equal(bad.status,2); assert.match(bad.stderr,/transport must be/);
});

test('TLS remote close fences coalesced and later application records and has bounded teardown', async t => {
  const socket = await localTls(t, peer => {
    setTimeout(()=>{
      const app = '{"jsonrpc":"2.0","method":"unexpected","params":{}}\n';
      peer.write('{"jsonrpc":"2.0","method":"transport.close","params":{"code":4003}}\n' + app);
      setTimeout(()=>{ if(!peer.destroyed) peer.write(app); },20).unref();
    },20).unref();
  });
  let messages = 0; socket.on('message',()=>messages++);
  const [code] = await once(socket,'close');
  assert.equal(code,4003); assert.equal(messages,0);
});

test('TLS pending output is capped and a paused authenticated peer cannot retain closing sockets', async t => {
  const socket = await localTls(t, peer => peer.pause());
  const closed = once(socket,'close');
  let overflow = false;
  for(let i=0;i<10000;i++) {
    try { socket.send(Buffer.alloc(32768)); }
    catch(error) { assert.match(error.message,/outbox overflow/); overflow = true; break; }
  }
  assert.equal(overflow,true);
  assert.ok(socket._socket.writableLength <= 1024*1024);
  assert.equal((await closed)[0],1013);
  const normal = await localTls(t, peer=>peer.pause());
  const done = once(normal,'close'), start=performance.now();
  normal.send(Buffer.alloc(512*1024)); normal.close();
  assert.equal((await done)[0],1000);
  assert.ok(performance.now()-start<1500,'close must force teardown, not drain forever');
});

for (const terminated of [false,true]) test(`TLS receive refuses records above 1 MiB, LF=${terminated}`, async t => {
  const socket = await localTls(t, peer => {
    setTimeout(() => peer.write('x'.repeat(1024*1024+1)+(terminated?'\n':'')),20);
  });
  let messages=0; socket.on('message',()=>messages++);
  assert.equal((await once(socket,'close'))[0],1009);
  assert.equal(messages,0);
});
