import test from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import { EventEmitter } from 'node:events';
import { Connector } from '../src/client.mjs';
import { TlsSocket } from '../src/transport.mjs';

// Model encrypted handshake progress below TlsSocket's decrypted data boundary.
// The inactivity timer deliberately resets on each fragment, just like Node's.
class PendingTls extends EventEmitter {
  destroyed = false;
  writable = true;
  writableLength = 0;
  destroys = [];
  writes = [];
  setTimeout(ms, callback) {
    this.idleMs = ms;
    this.idleCallback = callback;
    this.handshakeFragment();
  }
  handshakeFragment() {
    clearTimeout(this.idleTimer);
    if (this.idleMs) this.idleTimer = setTimeout(this.idleCallback, this.idleMs);
  }
  destroy(error) {
    this.destroys.push(error);
    this.destroyed = true;
    clearTimeout(this.idleTimer);
    queueMicrotask(() => {
      if (error) this.emit('error', error);
      this.emit('close');
    });
  }
  write(bytes, callback) { this.writes.push(bytes); callback?.(); }
  end() { this.destroy(); }
}

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pendingTimers = new Set();
  const set = globalThis.setTimeout;
  const clear = globalThis.clearTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
    const timer = set(() => { pendingTimers.delete(timer); callback(); }, ms);
    pendingTimers.add(timer);
    return timer;
  });
  t.mock.method(globalThis, 'clearTimeout', timer => {
    pendingTimers.delete(timer);
    clear(timer);
  });
  const sockets = [];
  const options = [];
  t.mock.method(tls, 'connect', opts => {
    options.push(opts);
    const socket = new PendingTls();
    sockets.push(socket);
    return socket;
  });
  return { sockets, options, pendingTimers, tick: ms => t.mock.timers.tick(ms) };
}

for (const method of ['open', 'connect']) {
  test(`${method}: partial TLS handshake activity cannot extend the ten-second opening deadline`, async t => {
    const f = fixture(t);
    const connector = new Connector({ url: 'tls://adapter.invalid:25680', token: 'fixture' });
    let rejected = 0;
    const opening = connector[method]().catch(error => { rejected++; throw error; });
    const rejection = assert.rejects(opening, /cannot connect/);
    const socket = f.sockets[0];
    let opens = 0;
    let closes = 0;
    connector.ws.on('open', () => opens++);
    connector.ws.on('close', () => closes++);
    for (let i = 0; i < 9; i++) { f.tick(1000); socket.handshakeFragment(); }
    f.tick(999);
    assert.equal(socket.destroyed, false);
    assert.equal(rejected, 0);
    f.tick(1);
    assert.equal(socket.destroys.length, 1);
    assert.match(socket.destroys[0].message, /TLS connect timeout/);
    assert.equal(connector.ws.readyState, 2);
    // A queued handshake completion cannot revive a timed-out transport.
    socket.emit('secureConnect');
    await rejection;
    assert.equal(rejected, 1);
    assert.equal(closes, 1);
    assert.equal(opens, 0);
    assert.deepEqual(socket.writes, []); // No hello, including connect().
    assert.equal(f.pendingTimers.size, 0);
    f.tick(30_000);
    assert.equal(socket.destroys.length, 1);
    assert.equal(f.sockets.length, 1);
    await assert.rejects(connector.open(), /single-session/);
    assert.equal(f.sockets.length, 1); // No retry or reconnect.
  });
}

test('secureConnect clears opening timer and preserves verified, established transport', async t => {
  const f = fixture(t);
  const connector = new Connector({ url: 'tls://adapter.invalid:25680', tls: { rejectUnauthorized: false } });
  const opening = connector.open();
  const socket = f.sockets[0];
  assert.equal(f.options[0].rejectUnauthorized, true);
  assert.equal(f.options[0].servername, 'adapter.invalid');
  f.tick(9999);
  socket.emit('secureConnect');
  assert.equal(await opening, connector);
  assert.equal(f.pendingTimers.size, 0);
  f.tick(30_000);
  assert.equal(socket.destroys.length, 0);
  assert.equal(connector.ws.readyState, 1);
  connector.ws.send('{"fixture":true}');
  assert.equal(socket.writes[0].toString(), '{"fixture":true}\n');
  connector.close();
  await Promise.resolve();
  assert.equal(f.pendingTimers.size, 0);
});

for (const cancel of ['close', 'terminate']) {
  test(`${cancel} while opening clears deadline and fences late secureConnect`, async t => {
    const f = fixture(t);
    const connector = new Connector({ url: 'tls://127.0.0.1:25680', token: 'fixture' });
    const rejection = assert.rejects(connector.connect(), /before open/);
    const socket = f.sockets[0];
    let opens = 0;
    connector.ws.on('open', () => opens++);
    f.tick(5000);
    connector.ws[cancel]();
    // Cancellation clears the deadline immediately, not only after close delivery.
    assert.equal(f.pendingTimers.size, 0);
    socket.emit('secureConnect');
    await rejection;
    f.tick(30_000);
    assert.equal(opens, 0);
    assert.equal(socket.destroys.length, 1);
    assert.deepEqual(socket.writes, []);
    assert.equal(f.sockets.length, 1);
  });
}

for (const event of ['error', 'close']) {
  test(`opening ${event} clears deadline before late destruction`, t => {
    const f = fixture(t);
    const transport = new TlsSocket('tls://adapter.invalid:25680');
    const socket = f.sockets[0];
    transport.on('error', () => {});
    f.tick(5000);
    socket.emit(event, new Error('fixture failure'));
    assert.equal(f.pendingTimers.size, 0);
    socket.emit('secureConnect');
    f.tick(30_000);
    assert.equal(socket.destroys.length, 0);
    assert.notEqual(transport.readyState, 1);
  });
}
