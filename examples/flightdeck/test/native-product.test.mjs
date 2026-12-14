// Pure Node transport tests: fake committed host, not Wasm/live-model/Paper proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { until } from '../../../connector/test/endpoint.mjs';
import { COGLET_REVISION, fitsCogletRequest } from '../coglet-host.mjs';
import { NativeTelemetry } from '../native-telemetry.mjs';
import { nativeDeck } from '../native-deck.mjs';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';

const corr = '1'.repeat(32), requestId = '2'.repeat(32), actionId = '3'.repeat(32);
const stateWire = x => JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data: { x } } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const outcome = { id: 'wire-1', source: 'adapter', result: { status: 'done', code: 'arrived', evidence: { pos: { x: 1.25 } } } };

function fixture(t, { dispatch, act, handle, initiallyOnline = true } = {}) {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  const calls = [], events = [], outputs = [], modelCalls = [], actionResults = [];
  let emit, closed = false;
  connector.act = async (op, body, args, options) => {
    const call = { op, body, args, options }; calls.push(call);
    if (act) return act(call, connector);
    const final = options.admit();
    assert.equal(typeof final === 'function' ? final() : final, true);
    return structuredClone(outcome);
  };
  const output = (type, args, guest = 'product') => emit({ type, guest, record_hash: 'a'.repeat(64),
    action: { id: actionId, correlation_id: corr, args } });
  const model = (prompt = 'native prompt') => emit({ type: 'llm.complete', guest: 'product', record_hash: 'b'.repeat(64),
    request: { id: requestId, model: 'minecraft-planner', correlation_id: corr, input: { prompt } } });
  const host = { boot: async () => ({ state: 'ready' }), close: () => { closed = true; }, trace: () => structuredClone(events),
    event: async (guest, event) => {
      events.push({ guest, ...event });
      if (handle) return handle({ guest, event, model, output });
      if (event.kind === 'user.request') model();
      if (event.kind === 'model.result') {
        const decision = JSON.parse(event.payload.decision_json);
        if (decision.action) output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
        else output('face.say', { text: decision.reply });
      }
      if (event.kind === 'body.receipt') model();
      if (guest === 'face') output('speech.speak_chunk', event.payload, 'face');
    } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: async (message, options) => {
      modelCalls.push({ message, options });
      const reply = dispatch ? await dispatch(message, options, modelCalls.length) : modelCalls.length === 1
        ? { reply: '', action: { skill: 'come', args_json: '{}' } } : { reply: 'I arrived.', action: null };
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } }, onOutput: o => outputs.push(o), onAction: (type, data) => { if (type === 'action.result') actionResults.push(data); }, createHost: options => { emit = options.onOutput; return host; } });
  const notify = (method, data, from = 'paper') => connector.emit('notification', {
    server: from, message: { method, params: { body: 'h_pip', data } },
  });
  notify('body.appeared', { owner: { player: 'p_owner', online: initiallyOnline } });
  t.after(() => product.close());
  return { product, connector, calls, events, outputs, modelCalls, actionResults, notify, isClosed: () => closed };
}

for (const [status, expected] of [['failed','failed'], ['refused','failed'], ['cancelled','aborted'], ['uncertain','paused'], ['needs_help','paused'], ['answered','done']])
test(`goal reflects committed terminal report ${status}, not pump completion`, async t => {
  const projections = [];
  const tel = new NativeTelemetry({ emit: (type,data) => { if(type === 'task.update') projections.push(data); }, body: () => 'h_pip' });
  const f = fixture(t, { handle({event,output}) {
    if(event.kind === 'user.request') output('product.report',{status});
  } });
  f.product.telemetry = tel;
  await f.product.chat('Build a second unicorn', {correlation_id:corr});
  assert.equal(projections.at(-1).goals[0].status,expected);
  assert.equal(tel.ctx('h_pip').goal.status,expected);
});

test('escaped advisory memory is omitted when the complete chat event exceeds the host frame', async t => {
  const f = fixture(t, { handle() {} });
  const memoryContextJson = JSON.stringify({ world: { builds: [{ note: '"'.repeat(7400) }] } });
  assert.ok(Buffer.byteLength(memoryContextJson) < 16384);
  const text = 'x'.repeat(4096);
  await f.product.chat(text, { correlation_id: corr, memoryContextJson });
  const event = f.events.find(e => e.kind === 'user.request');
  assert.equal(event.payload.intent, text);
  assert.equal(event.payload.memory_context_json, undefined);
  const { guest, ...wire } = event;
  assert.ok(fitsCogletRequest({ op: 'event', guest, event: wire }));
  assert.equal(f.isClosed(), false);
});

test('small advisory memory remains available to the native planner', async t => {
  const f = fixture(t, { handle() {} });
  const memoryContextJson = JSON.stringify({ world: { builds: [] } });
  await f.product.chat('Build a house', { correlation_id: corr, memoryContextJson });
  assert.equal(f.events.find(e => e.kind === 'user.request').payload.memory_context_json, memoryContextJson);
});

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

test('reconnect retires held inference and commits cancellation before a fresh turn without replay', async t => {
  const waiting = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async (_message, _options, count) => {
    if (count === 1) { entered.resolve(); await waiting.promise; }
    return { reply: count === 1 ? 'Old answer' : 'Fresh answer', action: null };
  } });
  const old = f.product.chat('Old request', { correlation_id: corr });
  const rejected = assert.rejects(old, /custody revoked/);
  await entered.promise;
  f.connector.emit('transport-closed', { server: 'paper', generation: 1 });
  await rejected;
  assert.equal(f.isClosed(), false);
  f.connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  f.notify('body.appeared', { owner: { player: 'p_owner', online: true } });
  await f.product.chat('New request', { correlation_id: '4'.repeat(32) });
  waiting.resolve(); await new Promise(setImmediate);
  assert.deepEqual(f.events.filter(e => ['user.request','host.cancel'].includes(e.kind)).map(e => e.kind),
    ['user.request', 'host.cancel', 'user.request']);
  assert.equal(f.events.filter(e => e.kind === 'model.result').length, 1);
  assert.equal(f.outputs.length, 1);
  assert.equal(f.outputs[0].action.args.text, 'Fresh answer');
  assert.equal(f.calls.length, 0);
});

test('model -> committed policy action -> FSF receipt -> next model -> committed Face', async t => {
  const f = fixture(t);
  await f.product.boot();
  await f.product.chat('Come here, then tell me.', { correlation_id: corr });
  assert.deepEqual(f.events.map(e => `${e.guest}:${e.kind}`), [
    'product:user.request', 'product:model.result', 'product:body.receipt', 'product:model.result', 'face:face.say',
  ]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].op, 'mc.goto');
  assert.equal(f.calls[0].body, 'h_pip');
  assert.deepEqual(f.calls[0].args, {});
  const receipt = f.events.find(e => e.kind === 'body.receipt');
  assert.equal(receipt.source, sources.body);
  assert.equal(receipt.payload.action_id, actionId);
  assert.deepEqual(JSON.parse(receipt.payload.outcome_json), outcome);
  assert.equal(f.modelCalls.length, 2);
  assert.equal(f.modelCalls[0].message.payload.prompt, 'native prompt');
  assert.deepEqual(f.modelCalls[0].message.payload.schema.required, ['action', 'disposition']);
  assert.equal(f.outputs[0].type, 'speech.speak_chunk');
  assert.equal(f.outputs[0].action.args.text, 'I arrived.');
  assert.ok(f.events.every(e => e.correlation_id === corr));
  assert.ok(f.events.every((e, i, a) => !i || e.seq > a[i - 1].seq));
});

test('read-only model answer never calls body; only native Face publishes text', async t => {
  const f = fixture(t, { dispatch: () => ({ reply: 'What would you like to build?', action: null }) });
  await f.product.chat('Can we build something?', { correlation_id: corr });
  assert.equal(f.calls.length, 0);
  assert.equal(f.outputs[0].guest, 'face');
  assert.equal(f.outputs[0].action.args.text, 'What would you like to build?');
});

test('coalesced fresh FSF observation reaches native policy before model result', async t => {
  const wait = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async () => { entered.resolve(); await wait.promise; return { reply: '', action: null }; } });
  const pending = f.product.chat('Look around.', { correlation_id: corr });
  await entered.promise;
  f.notify('body.appeared', {kind:'allay',capabilities:{moves:'fly'},owner:{player:'p_owner',online:true}});
  for (let seq = 1; seq <= 2; seq++) {
    assert.deepEqual(await f.product.deliver({ source: sources.world, kind: 'world.observation', seq,
      correlation_id: corr, payload: { state: { wire_json: stateWire(seq + 0.25) } } }), { observation: 'coalesced' });
  }
  wait.resolve(); await pending;
  const observations = f.events.filter(e => e.kind === 'world.observation');
  assert.equal(observations.length, 1);
  const data = JSON.parse(observations[0].payload.wire_json).params.data;
  assert.equal(data.kind,'allay'); assert.equal(data.capabilities.moves,'fly');
  assert.equal(data.x, 2.25);
  assert.ok(f.events.indexOf(observations[0]) < f.events.findIndex(e => e.kind === 'model.result'));
  await assert.rejects(f.product.deliver({ source: sources.world, kind: 'world.observation', seq: 2, correlation_id: corr }), /ingress/);
});

test('large Paper state is capped for the native guest with grounding intact', async t => {
  const f = fixture(t);
  const pos = { x: 1.25, y: 78, z: -0.5 };
  const data = { pos, owner: { player: 'p_owner', online: true, pos }, task: null, hp: 10,
    inventory: [{ item: 'minecraft:dirt', count: 1 }], entities: [], near: [],
    scan: Array.from({ length: 1000 }, (_, x) => ({ pos: { ...pos, x }, block: 'minecraft:stone' })) };
  const message = { jsonrpc: '2.0', method: 'mc.state', params: { body: 'h_pip', seq: 12, at: 1, data } };
  const wire = JSON.stringify(message);
  assert.ok(Buffer.byteLength(wire) > 16384);
  await f.product.deliver({ source: sources.world, kind: 'world.observation', seq: 1,
    correlation_id: corr, payload: { state: { wire_json: wire } } });
  const projected = f.events[0].payload.wire_json;
  assert.ok(Buffer.byteLength(projected) <= 16384);
  const state = JSON.parse(projected);
  const { data: projectedData, ...params } = state.params;
  assert.deepEqual({ ...state, params }, { ...message, params: { body: 'h_pip', seq: 12, at: 1 } });
  const { scan, truncated, ...mandatory } = projectedData;
  assert.equal(truncated, true);
  assert.ok(scan.length > 0 && scan.length < data.scan.length);
  const { scan: originalScan, ...original } = data;
  assert.deepEqual(mandatory, original);
  assert.equal(originalScan.length, 1000);
});

test('custody loss during inference aborts and fences a provider ignoring cancellation', async t => {
  const wait = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async () => { entered.resolve(); return wait.promise; } });
  const pending = f.product.chat('Come here.', { correlation_id: corr });
  await entered.promise;
  f.notify('mc.state', { owner: { player: 'p_owner', online: false } });
  assert.equal(f.modelCalls[0].options.signal.aborted, true);
  wait.resolve({ reply: '', action: { skill: 'come', args_json: '{}' } });
  await assert.rejects(pending, /custody revoked/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.events.filter(e => e.kind === 'model.result').length, 0);
  assert.equal(f.isClosed(), false); // The turn is retired; healthy native state is retained.
  assert.equal(f.product.current(f.product.epoch), false);
});

test('route replacement after body dispatch cannot publish a receipt or speech', async t => {
  const wait = deferred(), entered = deferred();
  const f = fixture(t, { act: () => { entered.resolve(); return wait.promise; } });
  const pending = f.product.chat('Come here.', { correlation_id: corr });
  await entered.promise;
  f.connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  wait.resolve(outcome);
  await assert.rejects(pending, /custody revoked/);
  assert.equal(f.events.filter(e => e.kind === 'body.receipt').length, 0);
  assert.equal(f.outputs.length, 0);
});

test('same-owner body reannouncement cannot move an in-flight model to a new route', async t => {
  const wait = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async () => { entered.resolve(); return wait.promise; } });
  const pending = f.product.chat('Come here.', { correlation_id: corr });
  await entered.promise;
  f.connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  f.notify('body.appeared', { owner: { player: 'p_owner', online: true } });
  wait.resolve({ reply: '', action: { skill: 'come', args_json: '{}' } });
  await assert.rejects(pending, /custody revoked/);
  assert.equal(f.calls.length, 0, 'a new same-owner route is not authority for the previous request');
});

test('reentrant owner-offline revocation rejects the final FSF action admission', async t => {
  let admitted;
  const f = fixture(t, { act: ({ options }, connector) => {
    const final = options.admit();
    connector.emit('notification', { server: 'paper', message: { method: 'mc.state',
      params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: false } } } } });
    admitted = final();
    return outcome;
  } });
  await assert.rejects(f.product.chat('Come here.', { correlation_id: corr }), /custody revoked/);
  assert.equal(admitted, false, 'owner presence must be rechecked immediately before send');
});

test('busy requests refuse without replacing or closing the active request', async t => {
  const wait = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async () => { entered.resolve(); await wait.promise; return { reply: '', action: null }; } });
  const pending = f.product.chat('Question one', { correlation_id: corr });
  await entered.promise;
  await assert.rejects(f.product.chat('Question two'), /busy/);
  assert.equal(f.isClosed(), false);
  wait.resolve(); await pending;
  assert.equal(f.modelCalls.length, 1);
});

test('pause sends only existing FSF safety Stop and fences a late model', async t => {
  const wait = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async (_m, _o, n) => {
    if (n === 1) return { reply: '', action: { skill: 'come', args_json: '{}' } };
    entered.resolve(); return wait.promise;
  }, act: ({ op }) => op === 'mc.stop' ? { source: 'adapter', result: { status: 'done', code: 'stopped' } } : outcome });
  const pending = f.product.chat('Come here.', { correlation_id: corr });
  await entered.promise;
  assert.equal((await f.product.pause()).paused, true);
  assert.equal(f.calls.at(-1).op, 'mc.stop');
  assert.equal(f.calls.at(-1).options.safetyStop, true);
  wait.resolve({ reply: 'Late', action: null });
  await assert.rejects(pending, /custody revoked/);
  assert.equal(f.outputs.length, 0);
});

test('confirmed Stop cancels an uncooperative model, commits host.cancel, and admits the next turn', async t => {
  const entered = deferred(), late = deferred();
  const f = fixture(t, {
    dispatch: async (_m, _o, n) => {
      if (n === 1) { entered.resolve(); return late.promise; }
      return { reply: 'Fresh answer', action: null };
    },
    act: () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } }),
  });
  const pending = f.product.chat('First', { correlation_id: corr });
  const rejected = assert.rejects(pending, /custody revoked/);
  await entered.promise;
  const paused = f.product.pause();
  assert.equal(f.product.pause(), paused, 'concurrent Stop shares one request');
  await assert.rejects(f.product.chat('Too soon'), /busy/);
  assert.equal((await paused).paused, true);
  await rejected;
  assert.equal(f.isClosed(), false);
  assert.equal(f.calls.length, 1, 'Stop sends even before any body action');
  assert.ok(f.events.some(e => e.kind === 'host.cancel'));
  await f.product.chat('Second');
  late.resolve({ reply: 'Stale answer', action: { skill: 'come', args_json: '{}' } });
  await new Promise(setImmediate);
  assert.deepEqual(f.outputs.map(o => o.action.args.text), ['Fresh answer']);
  assert.equal(f.calls.length, 1, 'the late model cannot act');
});

test('observations coalesce throughout Stop receipt and host.cancel without stealing the pump', async t => {
  const stopEntered = deferred(), stopReceipt = deferred(), cancelEntered = deferred(), cancelCommit = deferred();
  const f = fixture(t, {
    act: () => { stopEntered.resolve(); return stopReceipt.promise; },
    handle: async ({ event }) => {
      if (event.kind === 'host.cancel') { cancelEntered.resolve(); await cancelCommit.promise; }
    },
  });
  const paused = f.product.pause();
  await stopEntered.promise;
  const observe = seq => f.product.deliver({ source: sources.world, kind: 'world.observation', seq,
    correlation_id: corr, payload: { state: { wire_json: stateWire(seq) } } });
  assert.deepEqual(await observe(1), { observation: 'coalesced' });
  assert.equal(f.product.busy, false, 'no observation pump may enter while awaiting Stop');
  assert.equal(f.events.length, 0);
  await assert.rejects(f.product.chat('Too soon'), /busy/);
  stopReceipt.resolve({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  await cancelEntered.promise;
  assert.deepEqual(await observe(2), { observation: 'coalesced' });
  cancelCommit.resolve();
  assert.equal((await paused).paused, true);
  assert.equal(f.isClosed(), false);
  await f.product.chat('Next turn');
  assert.deepEqual(f.events.map(e => e.kind), ['host.cancel', 'world.observation', 'user.request']);
  assert.equal(f.events[1].payload.wire_json, stateWire(2));
});

test('idle Stop still reaches Paper, can repeat, and uncertain Stop never reopens', async t => {
  let confirmed = true;
  const f = fixture(t, { act: () => ({ source: confirmed ? 'adapter' : 'local',
    result: { status: confirmed ? 'done' : 'failed', code: confirmed ? 'stopped' : 'timeout' } }) });
  assert.equal((await f.product.pause()).paused, true);
  assert.equal((await f.product.pause()).paused, true);
  assert.equal(f.calls.length, 2);
  confirmed = false;
  assert.equal((await f.product.pause()).paused, false);
  await assert.rejects(f.product.chat('Do not resume'), /custody revoked/);
  assert.equal(f.isClosed(), true);
});

test('unmatched model reply closes the native session without action or retry', async t => {
  const f = fixture(t);
  f.product.modelPort = { dispatch: async () => ({ kind: 'llm.reply', correlation_id: 'f'.repeat(32), payload: { reply: {} } }) };
  await assert.rejects(f.product.chat('Come here.', { correlation_id: corr }), /unmatched/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.isClosed(), true);
});

for (const type of ['body.advance', 'mc.goto', 'speech.speak_chunk']) {
  test(`unbound ${type} output never gains effect authority`, async t => {
    const f = fixture(t, { handle: ({ event, output }) => {
      if (event.kind === 'user.request') output(type, {});
    } });
    await assert.rejects(f.product.chat('Come here.', { correlation_id: corr }), /unbound|uncommitted/);
    assert.equal(f.calls.length, 0);
    assert.equal(f.outputs.length, 0);
    assert.equal(f.isClosed(), true);
  });
}

test('initial offline appearance can join through authenticated same-route state', async t => {
  const f = fixture(t, { initiallyOnline: false, dispatch: () => ({ reply: 'Welcome', action: null }) });
  await assert.rejects(f.product.chat('Offline'), /custody revoked/);
  assert.equal(f.modelCalls.length, 0);
  f.notify('mc.state', { owner: { player: 'p_owner', online: true } });
  await f.product.chat('Joined');
  assert.equal(f.outputs[0].action.args.text, 'Welcome');
});

test('offline reappearance fences held inference through same-route rejoin', async t => {
  const waiting = deferred(), entered = deferred();
  const f = fixture(t, { dispatch: async (_message, _options, count) => {
    if (count === 1) { entered.resolve(); await waiting.promise; }
    return { reply: count === 1 ? 'Old answer' : 'Welcome back', action: null };
  } });
  const rejected = assert.rejects(f.product.chat('Old request'), /custody revoked/);
  await entered.promise;
  f.notify('body.appeared', { owner: { player: 'p_owner', online: false } });
  await rejected;
  await assert.rejects(f.product.chat('Offline'), /custody revoked/);
  f.notify('mc.state', { owner: { player: 'p_owner', online: true } });
  await f.product.chat('Rejoined');
  waiting.resolve(); await new Promise(setImmediate);
  assert.deepEqual(f.outputs.map(output => output.action.args.text), ['Welcome back']);
  assert.equal(f.events.filter(event => event.kind === 'host.cancel').length, 1);
});

test('idle owner rejoin reacquires only the original route and never revives owner Stop', async t => {
  const f = fixture(t, { dispatch: () => ({ reply: 'Welcome back', action: null }) });
  f.notify('mc.state', { owner: { player: 'p_owner', online: false } });
  await assert.rejects(f.product.chat('Offline'), /custody revoked/);
  f.notify('mc.state', { owner: { player: 'p_owner', online: true } });
  await f.product.chat('Rejoined');
  assert.equal(f.outputs[0].action.args.text, 'Welcome back');
  f.notify('body.stopped', {});
  f.notify('mc.state', { owner: { player: 'p_owner', online: false } });
  f.notify('mc.state', { owner: { player: 'p_owner', online: true } });
  await assert.rejects(f.product.chat('Stopped'), /custody revoked/);
});

for (const held of ['model', 'action']) {
  test(`owner Stop fences a held ${held} and retires the lease before fresh work`, async t => {
    const pending = deferred(), entered = deferred();
    const fences = [];
    const f = fixture(t, {
      async dispatch(_message, _options, round) {
        // The first action establishes a lease before the retained turn.
        if (held === 'model' && round === 3) { entered.resolve(); await pending.promise; }
        return round % 2 ? { reply: '', action: { skill: 'come', args_json: '{}' } }
          : { reply: 'Arrived', action: null };
      },
      async act({ options }) {
        const admit = options.admit();
        fences.push(admit);
        if (held === 'action' && fences.length === 1) { entered.resolve(); await pending.promise; }
        return outcome;
      },
    });
    const owner = { player: 'p_owner', online: true, stop_epoch: 'before' };
    f.notify('mc.state', { owner });
    if (held === 'model') await f.product.chat('Establish the lease');
    const rejected = assert.rejects(f.product.chat('Retained'), /custody revoked/);
    await entered.promise;
    f.notify('body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
    assert.equal(fences[0](), false);
    f.notify('mc.state', { owner });
    assert.equal(f.product.current(f.product.epoch), false);
    f.notify('mc.state', { owner: { ...owner, stop_epoch: 'after' } }, 'foreign');
    assert.equal(f.product.current(f.product.epoch), false);
    f.notify('mc.state', { owner: { ...owner, stop_epoch: 'after' } });
    assert.equal(f.product.current(f.product.epoch), true);
    assert.equal(fences[0](), false);
    pending.resolve();
    await rejected;

    const oldReceipts = f.events.filter(event => event.kind === 'body.receipt').length;
    assert.equal(oldReceipts, held === 'model' ? 1 : 0);
    f.product.modelPort.dispatch = async message => ({
      kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: f.calls.length === 1 ? { reply: '', action: { skill: 'come', args_json: '{}' } }
        : { reply: 'Fresh arrival', action: null } },
    });
    await f.product.chat('Fresh');
    assert.deepEqual(f.calls.map(call => call.op), ['mc.goto', 'mc.goto']);
    assert.equal(fences[0](), false);
    assert.equal(fences[1](), true);
    assert.deepEqual(f.events.filter(event => ['user.request', 'host.cancel'].includes(event.kind)).slice(-3)
      .map(event => event.kind), ['user.request', 'host.cancel', 'user.request']);
    assert.deepEqual(f.outputs.map(output => output.action.args.text),
      held === 'model' ? ['Arrived', 'Fresh arrival'] : ['Fresh arrival']);
  });
}

test('state cannot reacquire custody on a replacement route', async t => {
  const f = fixture(t);
  f.notify('mc.state', { owner: { player: 'p_owner', online: false } });
  f.connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  f.notify('mc.state', { owner: { player: 'p_owner', online: true } });
  await assert.rejects(f.product.chat('Do not adopt'), /custody revoked/);
  assert.equal(f.calls.length, 0);
});

test('failed guest remains closed but operator Stop still requires the exact adapter receipt', async t => {
  let confirmed = true;
  const f = fixture(t, { dispatch: () => { throw Error('provider failed'); },
    act: () => ({ source: confirmed ? 'adapter' : 'local', result: { status: 'done', code: 'stopped' } }) });
  await assert.rejects(f.product.chat('Fail'), /provider failed/);
  assert.equal(f.isClosed(), true);
  const authority = { route: f.connector.routes.get('h_pip'), admit: () => true };
  assert.equal((await f.product.pause(authority)).paused, true);
  assert.equal(f.calls[0].op, 'mc.stop');
  assert.equal(f.calls[0].options.safetyStop, true);
  assert.equal(f.connector.listenerCount('notification'), 0, 'temporary Stop binding is closed');
  confirmed = false;
  assert.equal((await f.product.pause(authority)).paused, false);
  await assert.rejects(f.product.chat('Must not reopen'), /custody revoked/);
});

test('Stop reacquires a replacement-route lease after completed native work, never reviving old admission', async t => {
  const f = fixture(t, { act: ({ op }) => op === 'mc.stop'
    ? { source: 'adapter', result: { status: 'done', code: 'stopped' } } : outcome });
  await f.product.chat('Come here');
  const oldAdmission = f.calls[0].options.admit();
  f.connector.emit('transport-closed', { server: 'paper', generation: 1 });
  f.connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  f.notify('body.appeared', { owner: { player: 'p_owner', online: true } });
  assert.equal(oldAdmission(), false);
  assert.equal((await f.product.pause()).paused, true);
  assert.equal(f.calls.at(-1).op, 'mc.stop');
  assert.equal(f.calls.at(-1).options.admit()(), false, 'confirmed lease is no longer pausing');
  assert.equal(f.isClosed(), false);
});

test('close removes listeners and refuses any further input', async t => {
  const f = fixture(t);
  assert.equal(f.connector.listenerCount('notification'), 2);
  f.product.close();
  assert.equal(f.connector.listenerCount('notification'), 0);
  assert.equal(f.connector.listenerCount('transport-closed'), 0);
  await assert.rejects(f.product.chat('Hi'), /custody revoked/);
});
for (const confirmed of [true, false]) {
  test(`same-route rejoin confirms Stop before fresh action (confirmed=${confirmed})`, async t => {
    const f = fixture(t, { act: ({ op, options }) => {
      assert.equal(options.admit()(), true);
      return op === 'mc.stop' ? { source: confirmed ? 'adapter' : 'local',
        result: { status: 'done', code: 'stopped' } } : outcome;
    } });
    await f.product.chat('First');
    const old = f.calls[0].options.admit();
    f.notify('mc.state', { owner: { player: 'p_owner', online: false } });
    f.notify('mc.state', { owner: { player: 'p_owner', online: true } });
    // Use an explicit two-round provider for this new turn.
    let round = 0;
    f.product.modelPort.dispatch = async message => ({ kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: ++round === 1 ? { reply: '', action: { skill: 'come', args_json: '{}' } }
        : { reply: 'Done', action: null } } });
    if (confirmed) await f.product.chat('Second');
    else await assert.rejects(f.product.chat('Second'), /Stop unconfirmed/);
    assert.deepEqual(f.calls.map(c => c.op), confirmed ? ['mc.goto', 'mc.stop', 'mc.goto'] : ['mc.goto', 'mc.stop']);
    assert.equal(old(), false);
  });
}

test('committed Face child speech drains before a following immediate action', async t => {
  const order = [];
  const f = fixture(t, { handle: ({ event, output }) => {
    if (event.kind === 'user.request') {
      output('face.say', { text: 'Coming' });
      output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
    }
    if (event.kind === 'face.say') output('speech.speak_chunk', event.payload, 'face');
    if (event.kind === 'body.receipt') output('face.say', { text: 'Arrived' });
  }, act: () => { order.push('action'); return outcome; } });
  f.product.onOutput = output => order.push(output.action.args.text);
  await f.product.chat('Come');
  assert.deepEqual(order, ['Coming', 'action', 'Arrived']);
});

test('NativeProduct rejects unsupported chat controls before guest ingress and keeps the next turn live', async t => {
  const f = fixture(t);
  await assert.rejects(f.product.chat('a\tb'), /invalid native owner chat/);
  const request = { source: sources.user, kind: 'user.request', seq: 1, correlation_id: corr };
  await assert.rejects(f.product.deliver({ ...request, payload: { intent: 'a\u009fb' } }), /invalid native owner chat/);
  assert.deepEqual(f.events, []);
  assert.equal(f.isClosed(), false);
  await f.product.deliver({ ...request, payload: { intent: 'a\nb' } });
  assert.equal(f.events[0].payload.intent, 'a\nb');
  assert.equal(f.modelCalls.length, 2);
  assert.equal(f.isClosed(), false);
});

test('dense Paper evidence is projected only for guest continuation', async t => {
  const blocks = Array.from({ length: 256 }, (_, i) => ({
    pos: { x: i % 16, y: 69, z: Math.floor(i / 16) }, block: 'minecraft:stone',
  }));
  const full = { id: 'scan', source: 'adapter', result: {
    status: 'done', code: 'queried', evidence: { what: 'nearest_blocks', blocks },
  } };
  const original = structuredClone(full);
  assert.ok(Buffer.byteLength(JSON.stringify(full)) > 8192);
  const f = fixture(t, {
    act: () => full,
    handle({ event, model, output }) {
      if (event.kind === 'user.request') model();
      if (event.kind === 'model.result' && JSON.parse(event.payload.decision_json).action)
        output('minecraft.act', { op: 'mc.query', args_json: '{"what":"nearest_blocks"}' });
      if (event.kind === 'body.receipt') {
        const wire = event.payload.outcome_json;
        assert.ok(Buffer.byteLength(wire) <= 8192);
        model(wire);
      }
    },
  });
  await f.product.chat('Scan nearby blocks', { correlation_id: corr });
  assert.equal(f.calls.length, 1);
  assert.equal(f.modelCalls.length, 2);
  const receipt = JSON.parse(f.modelCalls[1].message.payload.prompt);
  assert.equal(receipt.truncated, true);
  assert.equal(receipt.source, 'adapter');
  assert.equal(receipt.result.status, 'done');
  assert.equal(receipt.result.code, 'queried');
  assert.equal(receipt.result.evidence.what, 'nearest_blocks');
  const kept = receipt.result.evidence.blocks;
  assert.ok(kept.length > 0 && kept.length < 256);
  assert.deepEqual(kept, blocks.slice(0, kept.length));
  assert.deepEqual(f.actionResults.map(data => data.receipt), [original]);
  assert.deepEqual(full, original);
  assert.equal(f.isClosed(), false);
});

test('installed area and implicit-owner follow skills dispatch through FSF after the query receipt', async t => {
  const box = { x: 0, y: 70, z: 0, x2: 1, y2: 70, z2: 0 };
  const placed = y => ({ completed: 2, skipped: [], changed: [0, 1].map(x => ({
    pos: { x, y, z: 0 }, from: 'minecraft:air', to: 'minecraft:stone',
  })) });
  const steps = [
    ['query', { what: 'ground' }, 'queried', { what: 'ground', ground: { pos: { x: 0, y: 69, z: 0 }, block: 'minecraft:stone' } }],
    ['clear_area', { ...box, floor_y: 69 }, 'area_cleared', { completed: 0, changed: [],
      skipped: [0, 1].map(x => ({ pos: { x, y: 70, z: 0 }, code: 'already_air' })) }],
    ['fill_area', { ...box, block: 'minecraft:stone' }, 'area_filled', placed(70)],
    ['blueprint', { x: 0, y: 71, z: 0, shape: 'wall', block: 'minecraft:stone', size: { x: 2, y: 1, z: 1 } },
      'blueprint_built', placed(71)],
    ['follow', { player: 'p_owner', dist: 3, seconds: 12 }, 'deadline_reached', { pos: { x: 0, y: 70, z: 0 } }],
  ];
  const spoken = 'I built the platform and wall, then followed you.';
  let receiptIndex = 0, sendIndex = 0;
  const f = fixture(t, {
    act({ op, args, options }) {
      const [skill, expected, code, evidence] = steps[sendIndex++];
      assert.equal(op, 'mc.' + skill);
      assert.deepEqual(args, op === 'mc.follow' ? { ...expected, seconds: 5 } : expected);
      assert.equal(options.admit()(), true);
      assert.equal(options.deadline_s, 10);
      return { source: 'adapter', result: { status: 'done', code, evidence } };
    },
    dispatch(message, _options, count) {
      const step = steps[count - 1];
      if (count > 1) assert.match(message.payload.prompt, new RegExp(steps[count - 2][2]));
      if (!step) return { reply: spoken, action: null };
      assert.ok(message.payload.schema.properties.action.anyOf[1].properties.skill.enum.includes(step[0]));
      return { thought: 'Working on ' + step[0], reply: null, action: { skill: step[0], args_json: JSON.stringify(step[1]) } };
    },
    handle({ guest, event, model, output }) {
      if (guest === 'face') output('speech.speak_chunk', event.payload, 'face');
      else if (event.kind === 'user.request') {
        assert.equal(event.payload.play_profile, 'creative-sandbox');
        assert.deepEqual(event.payload.advertised_ops, steps.map(([skill]) => 'mc.' + skill));
        model();
      } else if (event.kind === 'body.receipt') {
        const { action_id, outcome_json } = event.payload;
        assert.equal(action_id, actionId);
        assert.equal(JSON.parse(outcome_json).result.code, steps[receiptIndex++][2]);
        model(outcome_json);
      } else if (event.kind === 'model.result') {
        const { thought, reply, action } = JSON.parse(event.payload.decision_json);
        if (thought) output('product.thought', { text: thought });
        if (reply) output('face.say', { text: reply });
        if (action) output('minecraft.act', { op: 'mc.' + action.skill, args_json: action.args_json });
      }
    },
  });
  f.connector.routes.get('h_pip').capabilities = { ops: steps.map(([skill]) => 'mc.' + skill) };
  f.notify('body.appeared', { owner: { player: 'p_owner', online: true, data_class: 'adult' },
    capabilities: { creative: true } });
  await f.product.chat('Clear and build a platform with a wall, then follow me.', { correlation_id: corr });
  assert.equal(receiptIndex, steps.length);
  assert.equal(f.modelCalls.length, steps.length + 1);
  assert.deepEqual(f.events.filter(e => e.guest === 'face').map(e => e.payload.text), [spoken]);
  assert.deepEqual(f.outputs.map(o => o.type), [...steps.map(() => 'product.thought'), 'speech.speak_chunk']);
  assert.ok(f.events.every(e => e.correlation_id === corr));
});

test('only the authenticated route supplies planner operations', async t => {
  const f = fixture(t, {
    dispatch(message) {
      const action = message.payload.schema.properties.action.anyOf[1];
      assert.deepEqual(action.properties.skill.enum, ['request_capability', 'factory_ticket', 'query', 'place', 'blueprint', 'expand_build_brief', 'compose_site_plan', 'refine_build_details', 'kb_search', 'kb_read']);
      assert.deepEqual(message.payload.schema.properties.actions.anyOf[1].items.properties.skill.enum,
        ['request_capability', 'factory_ticket', 'query', 'place', 'blueprint', 'kb_search', 'kb_read']);
      return { action: null };
    },
  });
  f.connector.routes.get('h_pip').capabilities = { ops: ['mc.place', 'mc.query', 'mc.blueprint', 'mc.reply'] };
  f.notify('body.appeared', { owner: { player: 'p_owner', online: true },
    capabilities: { ops: ['mc.fill_area', 'mc.clear_area'] } });
  await f.product.deliver({ source: sources.user, kind: 'user.request', seq: 1, correlation_id: corr,
    payload: { intent: 'Build a platform', advertised_ops: ['mc.fill_area'] } });
  const request = f.events.find(event => event.kind === 'user.request');
  assert.deepEqual(request.payload.advertised_ops, ['mc.place', 'mc.query', 'mc.blueprint']);
  assert.equal(f.calls.length, 0);
});

test('malformed committed area payloads and out-of-bounds follow never reach the connector', async t => {
  for (const args of [
    { op: 'mc.fill_area', args_json: '[]' },
    { op: 'mc.clear_area', args_json: '{' },
    { op: 'mc.follow', args_json: '{"dist":3,"seconds":61}' },
  ]) {
    const f = fixture(t, { handle({ event, output }) {
      if (event.kind === 'user.request') output('minecraft.act', args);
    } });
    await assert.rejects(f.product.chat('Run a skill', { correlation_id: corr }));
    assert.equal(f.calls.length, 0);
  }
});

test('native pump drains 64 full 32-step rounds with speech and terminal report', async t => {
  let rounds = 0, actions = 0;
  const step = { skill: 'come', args_json: '{}' };
  const f = fixture(t, {
    dispatch: () => ({ action: null, actions: Array(32).fill(step), reply: 'Working.', thought: 'Working' }),
    handle({ event, guest, model, output }) {
      const dispatchStep = () => {
        output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
        output('product.report', { status: 'working' });
      };
      if (event.kind === 'user.request') { output('product.report', { status: 'planning' }); model(); }
      if (event.kind === 'model.result') {
        rounds++;
        output('product.thought', { text: 'Working' });
        output('face.say', { text: 'Working.' });
        dispatchStep();
      }
      if (guest === 'face') output('speech.speak_chunk', event.payload, 'face');
      if (event.kind === 'body.receipt') {
        actions++;
        if (actions === 64 * 32) {
          output('face.say', { text: 'Reached the limit.' });
          output('product.report', { status: 'bounded' });
        } else if (actions % 32 === 0) model();
        else dispatchStep();
      }
    },
  });
  await f.product.chat('Build', { correlation_id: corr });
  assert.equal(rounds, 64);
  assert.equal(f.calls.length, 2048);
  assert.equal(f.outputs.at(-1).action.args.status, 'bounded');
  assert.equal(f.isClosed(), false);
});

test('oversized serialized model decisions become a guest failure without retiring the host', async t => {
  const step = { skill: 'come', args_json: '{}'.padEnd(4096) };
  const f = fixture(t, {
    dispatch: (_message, _options, attempt) => ({ action: null, actions: Array(attempt === 1 ? 8 : 7).fill(step) }),
    handle({ event, model }) { if (event.kind === 'user.request') model(); },
  });
  await f.product.chat('Oversized plan', { correlation_id: corr });
  assert.deepEqual(f.events.at(-1).payload, { request_id: requestId, error: 'Model decision exceeded native event size', retryable: true });
  assert.equal(f.isClosed(), false);
  assert.equal(f.calls.length, 0);
  await f.product.chat('Smaller plan', { correlation_id: corr });
  assert.equal(JSON.parse(f.events.at(-1).payload.decision_json).actions.length, 7);
});