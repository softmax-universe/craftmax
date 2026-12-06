import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { Connector } from '../src/client.mjs';

async function peer(t, { silent = false } = {}) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  t.after(async () => {
    for (const ws of server.clients) ws.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  const connected = once(server, 'connection');
  const c = new Connector({ url: `ws://127.0.0.1:${server.address().port}`, token: 'fixture' });
  await c.open();
  const [remote] = await connected;
  // Keep TCP open but never read/respond to the close frame: no timing race or Paper dependency.
  if (silent) remote._socket.pause();
  t.after(() => c.close());
  return { c, remote };
}

test('graceful close retains peer code and reason', async t => {
  const { c, remote } = await peer(t);
  remote.close(4003, 'replaced');
  assert.deepEqual(await c.whenClosed(), { code: 4003, reason: 'replaced' });
  c.close(); c.close();
});

test('local graceful close is acknowledged normally', async t => {
  const { c } = await peer(t);
  c.close();
  assert.deepEqual(await c.whenClosed(), { code: 1000, reason: '' });
});

test('silent peer cannot keep local close or pending requests alive', async t => {
  const { c } = await peer(t, { silent: true });
  const pending = assert.rejects(c.act('mc.stop', 'h_test'), /closed \(1006\)/);
  c.close(); c.close();
  assert.deepEqual(await c.whenClosed({ timeoutMs: 2500 }), { code: 1006, reason: '' });
  await pending;
});

test('whenClosed timeout removes its waiter without declaring a live transport closed', async t => {
  const { c } = await peer(t);
  for (let i = 0; i < 3; i++) {
    await assert.rejects(c.whenClosed({ timeoutMs: 5 }), /still open/);
    assert.equal(c.waiters.length, 0);
    assert.equal(c.closed, null);
  }
  c.close(); await c.whenClosed();
});

test('failed test teardown exits nonzero without waiting for a silent socket', async t => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  server.on('connection', ws => ws._socket.pause());
  t.after(async () => {
    for (const ws of server.clients) ws.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  const module = new URL('../src/client.mjs', import.meta.url).href;
  const script = `import {test} from 'node:test';
import {Connector} from ${JSON.stringify(module)};
test('injected close assertion failure', async t => {
  const c = new Connector({url:${JSON.stringify(`ws://127.0.0.1:${server.address().port}`)},token:'fixture'});
  t.after(() => c.close());
  await c.open();
  c.close();
  await c.whenClosed({timeoutMs:5});
});`;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // Run an independent test process, not the parent's binary reporter.
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const watchdog = setTimeout(() => child.kill('SIGKILL'), 4000);
  const [code, signal] = await once(child, 'exit'); clearTimeout(watchdog);
  assert.equal(signal, null, output);
  assert.equal(code, 1, output);
  assert.match(output, /still open after 5 ms/);
});
