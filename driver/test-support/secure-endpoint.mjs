// Invoked by SecureEndpointTest against the actual Java endpoint (no Paper required).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import tls from 'node:tls';
import { Connector } from './fixture-client.mjs';
import { networkSocket } from '../src/transport.mjs';
const [url, dir, auth] = process.argv.slice(2);
const file = name => readFileSync(join(dir, name));
const options = { ca: file('ca.pem'), ...(auth === 'mtls' ? { cert: file('client.pem'), key: file('client.key') } : {}) };
const client = (overrides = {}) => new Connector({ url, token: auth === 'token' ? 'fixture-token' : undefined, tls: options, ...overrides });
const c = client();
try {
  assert.equal((await c.connect()).server, 'secure-test');
  assert.equal((await c.act('mc.stop', 'h_none')).result.code, 'unknown_body');
  assert.deepEqual(c.violations, []);
} finally { c.close(); }

async function refused(tlsOptions) {
  const socket = networkSocket(url, tlsOptions);
  let messages = 0;
  socket.on('message', () => messages++);
  // A TLS 1.3 client may emit secureConnect before the server's certificate refusal arrives.
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.terminate(); reject(new Error('bad certificate was not refused')); }, 4000);
    socket.on('error', () => {});
    socket.on('close', () => { clearTimeout(timer); resolve(); });
    socket.on('open', () => socket.send('{"jsonrpc":"2.0","id":"untrusted","method":"hello","params":{"version":"0.1","token":"fixture-token"}}'));
  });
  assert.equal(messages, 0, 'untrusted certificate must be refused before reading hello');
}
await refused({ ...options, ca: file('wrong.pem') }); // untrusted server CA
await refused({ ...options, servername: 'wrong.example.invalid' }); // wrong server identity
if (auth === 'mtls') {
  await refused({ ca: file('ca.pem'), cert: file('wrong.pem'), key: file('wrong.key') });
  await refused({ ca: file('ca.pem') });
  const noBearer = client();
  await noBearer.connect(); noBearer.close();
} else {
  const noBearer = client({ token: undefined });
  await noBearer.open();
  const result = await noBearer.request('hello', { version: '0.1' });
  assert.equal(result.error.data.code, 'unauthorized');
  assert.equal((await noBearer.whenClosed()).code, 4001);
}
if (url.startsWith('tls:')) {
  const stream = client();
  await stream.connect();
  // Coalesced and fragmented records, including a fragmented UTF-8 codepoint.
  const msg = id => JSON.stringify({ jsonrpc:'2.0', id, method:'mc.stop', params:{body:'h_none',deadline_s:1,args:{}} });
  stream.ops.set('split-ü', 'mc.stop'); stream.ops.set('coalesced', 'mc.stop');
  const data = Buffer.from(msg('split-ü') + '\n' + msg('coalesced') + '\n');
  const split = data.indexOf(Buffer.from('ü')) + 1;
  stream.ws._socket.write(data.subarray(0, split));
  stream.ws._socket.write(data.subarray(split));
  assert.equal((await stream.next(m => m.id === 'split-ü')).result.code, 'unknown_body');
  assert.equal((await stream.next(m => m.id === 'coalesced')).result.code, 'unknown_body');
  // Exactly 65536 UTF-8 bytes are allowed; one extra byte without newline is closed.
  stream.sendRaw('x'.repeat(65536));
  assert.equal((await stream.next(m => m.error)).error.data.code, 'parse_error');
  stream.ws._socket.write(Buffer.alloc(65537, 120));
  assert.equal((await stream.whenClosed()).code, 1009);
  // Invalid UTF-8 is not silently converted to replacement characters.
  const invalid = client(); await invalid.connect();
  invalid.ws._socket.write(Buffer.from([0xff, 0x0a]));
  assert.equal((await invalid.whenClosed()).code, 1007);
}
console.log(`secure endpoint ${new URL(url).protocol} ${auth}: authenticated exchange, chain/identity rejection, auth and framing PASS`);
