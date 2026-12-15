// Pure Node Deck lifecycle tests: fake committed host, not Wasm/live-model/Paper proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { until } from '../../../connector/test/endpoint.mjs';
import { COGLET_REVISION } from '../coglet-host.mjs';
import { nativeDeck } from '../native-deck.mjs';

const actionId = '3'.repeat(32);
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const outcome = { id: 'wire-1', source: 'adapter', result: { status: 'done', code: 'arrived', evidence: { pos: { x: 1.25 } } } };

for (const mode of ['metadata' , 'offline', 'route', 'closed', 'closed-chat']) test(`Deck reacquires custody for the next chat (${mode})`, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-reannounce-'));
  const connector = new EventEmitter(), errors = [], calls = [], hosts = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    assert.equal(options.admit()(), true);
    calls.push(op);
    if (op === 'mc.follow') return { source: 'adapter', result: { status: 'done', code: 'started' } };
    return op === 'mc.stop' ? { source: 'adapter', result: { status: 'done', code: 'stopped' } } : outcome;
  };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: 'h_pip', owner: 'p_owner',
    sidecar: { thread: 'reannounce', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e.message); } },
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
    createHost({ onOutput }) {
      const host = { closed: false, boot: async () => {}, close() { this.closed = true; }, trace: () => [],
        async event(guest, event) {
          if (event.kind === 'user.request') onOutput({ guest, type: 'minecraft.act',
            action: { id: actionId, correlation_id: event.correlation_id, args: { op: 'mc.goto', args_json: '{}' } } });
        } };
      hosts.push(host); return host;
    },
  });
  t.after(async () => { await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  let seq = 0;
  const notify = (method, data) => connector.emit('notification', { server: 'paper',
    message: { method, params: { body: 'h_pip', seq: ++seq, data } } });
  const owner = { player: 'p_owner', online: true, data_class: 'public-minor' };
  notify('body.appeared', { owner });
  await deck.controls.chat('Come here.');
  await new Promise(setImmediate);
  const old = deck.products.get('h_pip'), fence = old.fencedConnector;
  if (mode === 'metadata') {
    assert.equal(deck.controls.action('mc.follow', { player: owner.player }).accepted, true);
    await new Promise(setImmediate);
    await assert.rejects(deck.controls.chat('Come here.'), /Native product busy/);
  }
  if (mode === 'route') connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  if (mode.startsWith('closed')) await old.close();
  else if (mode === 'offline') {
    notify('body.appeared', { owner: { ...owner, online: false } });
    assert.equal(deck.products.has('h_pip'), false);
  } else notify('body.appeared', { owner: { ...owner, data_class: 'adult' }, play_profile: 'creative-sandbox' });
  if (mode !== 'closed-chat') notify('mc.state', { owner: mode === 'offline' ? owner : { ...owner, data_class: 'adult' } });
  assert.equal((await deck.controls.chat('Come here.')).accepted, true);
  await new Promise(setImmediate);
  assert.notEqual(deck.products.get('h_pip'), old);
  assert.equal(old.closed, true);
  assert.equal(hosts[0].closed, true);
  assert.equal(old.current(old.epoch), false);
  assert.notEqual(deck.products.get('h_pip').fencedConnector, fence);
  assert.deepEqual(calls, ['mc.goto', ...(mode === 'metadata' ? ['mc.follow'] : []), 'mc.stop', 'mc.goto']);
  assert.deepEqual(errors, Array(mode === 'metadata' ? 3 : 2).fill('Turn ended: no_progress'));
});

test('reannouncement during configured helper boot returns the successor Deck without leaking listeners', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-boot-reannounce-'));
  const connector = new EventEmitter(), entered = deferred(), boot = deferred();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  const hosts = [];
  const pending = nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: 'h_pip', owner: 'p_owner',
    sidecar: { thread: 'boot', view: {}, emit() {}, projectPresence() {}, error() {} },
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
    createHost() {
      const index = hosts.length;
      const host = { closed: false, async boot() { if (!index) { entered.resolve(); await boot.promise; } },
        close() { this.closed = true; }, event: async () => {}, trace: () => [] };
      hosts.push(host); return host;
    },
  });
  await entered.promise;
  const announce = data_class => connector.emit('notification', { server: 'paper', message: {
    method: 'body.appeared', params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true, data_class } } } } });
  announce('public-minor'); announce('adult');
  await new Promise(setImmediate);
  assert.equal(hosts.length, 1, 'replacement cannot open the journal before the old boot settles');
  boot.resolve();
  const deck = await pending;
  t.after(async () => { await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  assert.equal(hosts.length, 2);
  assert.equal(hosts[0].closed, true);
  assert.equal(hosts[1].closed, false);
  assert.equal((await deck.controls.chat('Come here.')).accepted, true);
  await new Promise(setImmediate);
  await deck.close();
  assert.ok(hosts.every(host => host.closed));
  assert.equal(connector.listenerCount('notification'), 0);
  assert.equal(connector.listenerCount('transport-closed'), 0);
});

for (const loss of ['offline', 'gone']) test(`lost configured boot keeps diagnostics available and closes successors (${loss})`, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-boot-loss-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), entered = deferred(), boot = deferred(), hosts = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => { assert.fail('unexpected action during boot'); };
  const pending = nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: 'h_pip', owner: 'p_owner',
    sidecar: { thread: 'boot-loss', view: {}, emit() {}, projectPresence() {}, error() {} },
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
    createHost() {
      const first = !hosts.length;
      const host = { closed: false, async boot() { if (first) { entered.resolve(); await boot.promise; } },
        close() { this.closed = true; }, event: async () => {}, trace: () => [] };
      hosts.push(host); return host;
    },
  });
  // Bootstrap failure now returns a degraded Deck instead of rejecting startup.
  await entered.promise;
  const announce = (data_class, online = true) => connector.emit('notification', { server: 'paper', message: {
    method: 'body.appeared', params: { body: 'h_pip', data: { owner: { player: 'p_owner', online, data_class } } } } });
  announce('public-minor'); announce('adult');
  await new Promise(setImmediate);
  assert.equal(hosts.length, 1, 'successor waits for the superseded startup');
  if (loss === 'offline') announce('adult', false);
  else {
    connector.routes.delete('h_pip');
    connector.emit('notification', { server: 'paper', message: { method: 'body.gone', params: { body: 'h_pip' } } });
  }
  boot.resolve();
  const deck = await pending;
  t.after(() => deck.close());
  assert.equal((await deck.controls.getHealth()).status, 'degraded');
  await deck.close();
  assert.ok(hosts.every(host => host.closed));
  assert.equal(connector.listenerCount('notification'), 0);
  assert.equal(connector.listenerCount('transport-closed'), 0);
});

test('failed automatic replacement waits for explicit chat or fresh custody, not state ticks', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-failed-replacement-'));
  const connector = new EventEmitter(), errors = [], hosts = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  let failBoot = false, holdClose = false;
  const cleanup = deferred();
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: 'h_pip', owner: 'p_owner',
    sidecar: { thread: 'failed', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e.message); } },
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
    createHost() {
      const index = hosts.length;
      const host = { boot: async () => { if (failBoot) throw Error('boot failed'); },
        close() { if (holdClose && index === 1) return cleanup.promise; }, event: async () => {}, trace: () => [] };
      hosts.push(host); return host;
    },
  });
  t.after(async () => { await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  const notify = (method, data) => connector.emit('notification', { server: 'paper', message: {
    method, params: { body: 'h_pip', data } } });
  const owner = { player: 'p_owner', online: true };
  notify('body.appeared', { owner: { ...owner, data_class: 'public-minor' } });
  failBoot = true; holdClose = true;
  notify('body.appeared', { owner: { ...owner, data_class: 'adult' } });
  await new Promise(setImmediate);
  notify('mc.state', { owner });
  await new Promise(setImmediate);
  assert.equal(hosts.length, 2, 'held cleanup must not clear the automatic attempt marker');
  cleanup.resolve();
  await new Promise(setImmediate);
  for (let seq = 1; seq <= 3; seq++) {
    notify('mc.state', { owner });
    await new Promise(setImmediate);
  }
  assert.equal(hosts.length, 2);
  assert.deepEqual(errors, ['Companion bootstrap failed']);
  await assert.rejects(deck.controls.chat('Come here.'), error => error.code === 'BOOTSTRAP_TIMEOUT');
  assert.equal(hosts.length, 3);
  notify('mc.state', { owner });
  await new Promise(setImmediate);
  assert.equal(hosts.length, 3, 'failed chat-triggered boot also suppresses automatic retry');
  failBoot = false;
  assert.equal((await deck.controls.chat('Come here.')).accepted, true);
  assert.equal(hosts.length, 4);
  await new Promise(setImmediate);
  failBoot = true;
  notify('body.appeared', { owner: { ...owner, data_class: 'public-minor' } });
  await new Promise(setImmediate);
  assert.equal(hosts.length, 5, 'fresh custody permits one new automatic attempt');
});

test('Deck close awaits superseded fresh initialization after body removal', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-init-removal-'));
  const bin = join(directory, 'init-fixture'), entered = join(directory, 'entered'), release = join(directory, 'release');
  writeFileSync(bin, `#!${process.execPath}\nimport {existsSync, appendFileSync} from 'node:fs';\nif (process.argv[2] === '--init') appendFileSync(${JSON.stringify(entered)}, 'ready\\n');\nconst timer = setInterval(() => { if (existsSync(${JSON.stringify(release)})) clearInterval(timer); }, 10);\n`, { mode: 0o755 });
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => { assert.fail('unexpected action'); };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test', CRAFTMAX_INIT: '1', COGLET_BIN: bin }, directory, connector, owner: 'p_owner',
    sidecar: { thread: 'init', view: {}, emit() {}, projectPresence() {}, error() {} },
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
  });
  t.after(async () => { writeFileSync(release, 'go'); await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  const deadline = Date.now() + 5000;
  while (!existsSync(entered) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(existsSync(entered), true, 'real initialization process entered');
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body: 'h_pip', data: { owner: { player: 'p_owner', online: true, data_class: 'adult' } } } } });
  connector.emit('notification', { server: 'paper', message: { method: 'mc.heard', params: {
    body: 'h_pip', seq: 1, data: { player: 'p_owner', text: 'Come here.' } } } });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(readFileSync(entered, 'utf8'), 'ready\n', 'no parallel initialization on reannouncement/chat');
  connector.routes.delete('h_pip');
  connector.emit('notification', { server: 'paper', message: { method: 'body.gone', params: { body: 'h_pip' } } });
  let closed = false;
  const closing = deck.close().then(() => { closed = true; });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(closed, false, 'shutdown retains superseded startup until subprocess exit');
  writeFileSync(release, 'go');
  await closing;
  assert.equal(connector.listenerCount('notification'), 0);
});

test('online state queues one recovery behind superseded pre-host initialization', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-init-recovery-'));
  const bin = join(directory, 'companion'), entered = join(directory, 'entered'), release = join(directory, 'release');
  const commands = join(directory, 'commands'), body = 'h_pip', owner = 'p_owner';
  writeFileSync(bin, `#!${process.execPath}
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
if (process.argv[2] === '--init') {
  appendFileSync(${JSON.stringify(entered)}, 'init\\n');
  while (!existsSync(${JSON.stringify(release)})) await sleep(5);
  mkdirSync(process.argv[4]);
} else {
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, op, guest, event } = JSON.parse(line);
    appendFileSync(${JSON.stringify(commands)}, (event?.kind ?? op) + '\\n');
    console.log(JSON.stringify({ id, ok: true, result: { revision: '${COGLET_REVISION}',
      state: 'ready', guest, committed: { journal: { status: 'committed', record_hash: 'a'.repeat(64), actions: [] } } } }));
  }
}
`, { mode: 0o755 });
  const connector = new EventEmitter();
  connector.routes = new Map([[body, { server: 'paper', generation: 1 }]]);
  connector.act = async () => { assert.fail('unexpected action'); };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test', CRAFTMAX_INIT: '1', COGLET_BIN: bin }, directory, connector, owner,
    sidecar: { thread: 'init-recovery', view: {}, emit() {}, projectPresence() {}, error() {} },
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
  });
  t.after(async () => { writeFileSync(release, 'go'); await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  let seq = 0;
  const send = (method, online) => connector.emit('notification', { server: 'paper', message: {
    method, params: { body, seq: ++seq, at: Date.now(), data: { owner: { player: owner, online } } },
  } });
  send('body.appeared', true);
  await until(() => existsSync(entered));
  connector.routes.set(body, { server: 'paper', generation: 2 });
  send('body.appeared', false);
  assert.equal(deck.isLive(body), false);
  send('mc.state', true);
  send('mc.state', true);
  assert.equal(deck.isLive(body), true);
  assert.equal(deck.products.has(body), false);
  writeFileSync(release, 'go');
  await until(() => deck.products.get(body)?.host.ready);
  const product = deck.products.get(body);
  await product.idle;
  assert.equal(product.current(product.epoch), true);
  assert.equal(product.needsRecovery, true);
  assert.equal(readFileSync(entered, 'utf8'), 'init\n');
  assert.deepEqual(readFileSync(commands, 'utf8').trim().split('\n').filter(kind => kind !== 'world.observation'), ['boot']);
});

