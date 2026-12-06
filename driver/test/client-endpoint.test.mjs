import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from '../node_modules/ws/wrapper.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { Connector } from '../src/client.mjs';

const token = 'transport-test-secret';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const unknown = () => ({ status: 'rejected', code: 'unknown_body', note: '', evidence: {} });
const noBody = () => ({ act: unknown, close() {} });
async function setup(t, factory = noBody) {
  const endpoint = await startEndpoint({ token, createSession: factory });
  t.after(() => endpoint.close().catch(() => {}));
  const clients = [];
  t.after(() => clients.forEach(c => c.close()));
  const client = () => { const c = new Connector({ url: endpoint.url, token }); clients.push(c); return c; };
  return { endpoint, client };
}

test('shared real connection suite against transport-only no-body session', { timeout: 60_000 }, async t => {
  const { endpoint } = await setup(t);
  const env = { ...process.env, ADAPTER_TOKEN: token, CRAFTMAX_PROXY_URL: endpoint.url };
  delete env.NODE_TEST_CONTEXT; // Child must run its suite, not inherit the runner's child marker.
  // A transport-only config must not impersonate the live player configuration.
  const directory = mkdtempSync(join(tmpdir(), 'craftmax-transport-subset-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const config = join(directory, 'transport-only.json');
  writeFileSync(config, JSON.stringify({ suite_policy: fileURLToPath(new URL('../conformance/client-skips.json', import.meta.url)) }));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../conformance/run.mjs', import.meta.url)),
    '--config', config, '--suite', 'connection'], {
    env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', b => { output += b; });
  child.stderr.on('data', b => { output += b; });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const [code] = await once(child, 'exit');
  t.diagnostic(output);
  assert.equal(code, 0, output);
  assert.match(output, /# tests 9/);
  assert.match(output, /# pass 9/);
  assert.match(output, /selected suites \(1\): connection/);
  assert.match(output, /policy skips \(20\):/);
  assert.match(output, /SKIP build: Optional typed-mind build fixtures/);
  assert.match(output, /SKIP mine: Optional typed-mind mining fixtures/);
  assert.match(output, /SUBSET RUN - does not establish full configured conformance/);
  assert.doesNotMatch(output, /skipping running files/);
});

test('listener is loopback-only and factory is never called for invalid hello', async t => {
  await assert.rejects(startEndpoint({ token, host: '0.0.0.0', createSession: noBody }), /loopback/);
  let creates = 0;
  const { client } = await setup(t, () => { creates++; return noBody(); });
  for (const params of [{ version: '0.1', token: 'wrong' }, { version: '2.0', token }, { version: 'oops', token }]) {
    const c = client(); await c.open();
    assert.ok((await c.request('hello', params)).error);
    c.close();
  }
  assert.equal(creates, 0);
});

test('in-flight duplicates run once; completed duplicates replay immutable first result even with changed args', async t => {
  const gate = deferred(); let calls = 0;
  const result = unknown();
  const { client } = await setup(t, () => ({ close() { gate.resolve(); }, async act() { calls++; await gate.promise; return result; } }));
  const c = client(); await c.connect();
  const first = c.act('mc.stop', 'h_one', {}, { id: 'same' });
  c.sendRaw({ jsonrpc: '2.0', id: 'same', method: 'mc.stop', params: { body: 'h_two', deadline_s: 5, args: {} } });
  await sleep(50); assert.equal(calls, 1); gate.resolve();
  const response = await first;
  await assert.rejects(c.next(m => m.id === 'same', { timeoutMs: 50 }), /no matching/);
  result.note = 'mutated';
  assert.deepEqual(await c.act('mc.stop', 'h_two', {}, { id: 'same' }), response);
  assert.equal(calls, 1);
});

test('replacement waits for close AND in-flight unwind; queued actions cannot acquire old body', async t => {
  const closeGate = deferred(), actGate = deferred(), started = deferred(), closing = deferred();
  let creates = 0, acts = 0;
  const { client } = await setup(t, () => {
    creates++;
    if (creates > 1) return noBody();
    return { async act() { acts++; started.resolve(); await actGate.promise; return unknown(); },
      async close() { closing.resolve(); await closeGate.promise; } };
  });
  const a = client(); await a.connect();
  a.sendRaw({ jsonrpc: '2.0', id: 'running', method: 'mc.stop', params: { body: 'h_one', deadline_s: 5, args: {} } });
  await started.promise;
  const b = client(); const connected = b.connect();
  await closing.promise;
  assert.equal((await a.whenClosed()).code, 4003);
  assert.equal(creates, 1);
  closeGate.resolve(); await sleep(30); assert.equal(creates, 1);
  actGate.resolve(); await connected;
  assert.equal(creates, 2); assert.equal(acts, 1);
});

test('racing valid hellos serialize factories and cleanup', async t => {
  const firstCreation = deferred(), entered = deferred(); let creates = 0, owners = 0, maxOwners = 0;
  const { client } = await setup(t, async () => {
    const n = ++creates;
    if (n === 1) { entered.resolve(); await firstCreation.promise; }
    owners++; maxOwners = Math.max(owners, maxOwners);
    return { act: unknown, close() { owners--; } };
  });
  const a = client(); const ac = a.connect(); await entered.promise;
  const b = client(); const bc = b.connect();
  firstCreation.resolve(); await Promise.all([ac, bc]);
  assert.equal((await a.whenClosed()).code, 4003);
  assert.equal(creates, 2); assert.equal(maxOwners, 1);
});

test('disconnect during factory creation closes its late session before next admission', async t => {
  const gate = deferred(), entered = deferred(); let creates = 0, closed = 0;
  const { client } = await setup(t, async () => {
    creates++;
    if (creates === 1) { entered.resolve(); await gate.promise; }
    return { act: unknown, close() { closed++; } };
  });
  const a = client(); await a.open();
  a.sendRaw({ jsonrpc: '2.0', id: 'hello', method: 'hello', params: { token, version: '0.1' } });
  await entered.promise; a.close(); await a.whenClosed();
  const b = client(); const bc = b.connect();
  await sleep(30); assert.equal(creates, 1);
  gate.resolve(); await bc; assert.equal(closed, 1); assert.equal(creates, 2);
});

test('failed cleanup permanently fences new factories and close reports failure', async t => {
  let creates = 0;
  const { endpoint, client } = await setup(t, () => { creates++; return { act: unknown, close() { throw new Error('release failed'); } }; });
  const a = client(); await a.connect();
  const b = client(); await assert.rejects(b.connect(), /closed/);
  const c = client(); await c.open().catch(() => {}); await c.whenClosed();
  assert.equal(creates, 1);
  await assert.rejects(endpoint.close(), /release failed/);
});

test('events are schema-checked, sequenced per connection and revoked on disconnect', async t => {
  const emitters = [];
  const { client } = await setup(t, () => ({ act: unknown, close() {}, announce(emit) {
    emitters.push(emit);
    assert.throws(() => emit('body.gone', { body: 'h_one', data: { reason: 'invalid' } }), /invalid outbound/);
    emit('body.gone', { body: 'h_one', data: { reason: 'removed' } });
  } }));
  const a = client(); await a.connect();
  const e = await a.next(m => m.method === 'body.gone'); assert.equal(e.params.seq, 1);
  emitters[0]('body.gone', { body: 'h_one', data: { reason: 'died' } });
  assert.equal((await a.next(m => m.method === 'body.gone')).params.seq, 2);
  const b = client(); await b.connect(); await a.whenClosed();
  assert.equal((await b.next(m => m.method === 'body.gone')).params.seq, 1);
  assert.equal(emitters[0]('body.gone', { body: 'h_one', data: { reason: 'removed' } }), false);
  assert.deepEqual(b.violations, []);
});

test('cleanup timeout fences permanently, including late completion', { timeout: 10_000 }, async t => {
  const gate = deferred(); let creates = 0;
  const { endpoint, client } = await setup(t, () => {
    creates++;
    return { act: unknown, close: () => gate.promise };
  });
  const a = client(); await a.connect();
  const b = client(); await assert.rejects(b.connect(), /closed/);
  assert.equal(creates, 1);
  gate.resolve();
  const c = client(); await c.open(); await c.whenClosed();
  assert.equal(creates, 1);
  await assert.rejects(endpoint.close(), /cleanup budget/);
});

test('factory failures and announcement failures fence; cleanup failure from act also fences', async t => {
  for (const phase of ['factory', 'announce', 'act']) {
    let creates = 0;
    const { endpoint, client } = await setup(t, () => {
      creates++;
      if (phase === 'factory') throw new Error('factory failed');
      return { close() {}, announce() { if (phase === 'announce') throw new Error('announce failed'); },
        act() { throw Object.assign(new Error('executor cleanup failed'), { code: 'cleanup_failed' }); } };
    });
    const a = client();
    if (phase === 'factory') await assert.rejects(a.connect(), /closed/);
    else {
      await a.connect();
      if (phase === 'act') a.sendRaw({ jsonrpc: '2.0', id: 'a', method: 'mc.stop', params: { body: 'h_one', deadline_s: 5, args: {} } });
      await a.whenClosed();
    }
    const b = client(); await b.open(); await b.whenClosed();
    assert.equal(creates, 1);
    await assert.rejects(endpoint.close(), /failed/);
  }
});

test('binary frames are refused without executing actions; invalid session results close without fake success', async t => {
  let acts = 0;
  const { endpoint } = await setup(t, () => ({ close() {}, act() { acts++; return { status: 'done', code: 'arrived', note: '', evidence: {} }; } }));
  const ws = new WebSocket(endpoint.url); t.after(() => ws.terminate());
  await once(ws, 'open');
  const next = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try { return JSON.parse((await once(ws, 'message', { signal: controller.signal }))[0]); }
    finally { clearTimeout(timer); }
  };
  let response = next(); ws.send(Buffer.from('{}')); assert.equal((await response).error.data.code, 'bad_message');
  response = next(); ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'h', method: 'hello', params: { token, version: '0.1' } })); await response;
  const closed = once(ws, 'close');
  ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'mc.stop', params: { body: 'h_one', deadline_s: 5, args: {} } }));
  assert.equal((await closed)[0], 1011); assert.equal(acts, 1);
});
