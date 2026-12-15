// Pure-Node deferred transport/host probes for native Deck admission.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { realtimeRoutes } from '../voice-session.mjs';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const done = code => ({ source: 'adapter', result: { status: 'done', code } });
async function setup(t, { act, boot = async () => {}, event = async () => {} } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-admission-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), events = [];
  connector.routes = new Map(['h_pip', 'h_dot'].map(b => [b, { server: 'paper', generation: 1 }]));
  connector.act = act ?? (async () => done('stopped'));
  const deck = await nativeDeck({ env: { LLM_MODEL: 'one', CRAFTMAX_MODELS: 'one,two' }, directory,
    connector, body: 'h_pip', owner: 'p_owner',
    sidecar: { thread: 'admission', view: {}, emit(type, data) { events.push({ type, data }); }, projectPresence() {}, error(e) { events.push({ type: 'error', data: e }); } },
    modelPort: { dispatch() { throw Error('unexpected model'); } },
    createHost: () => ({ boot, close() {}, trace: () => [], event }),
  });
  t.after(() => deck.close());
  for (const body of connector.routes.keys()) connector.emit('notification', { server: 'paper', message: {
    method: 'body.appeared', params: { body, data: { owner: { player: 'p_owner', online: true } } },
  } });
  return { deck, connector, events };
}

for (const stopQueued of [false, true]) test('idle observation admits settings and reserves chat (Stop=' + stopQueued + ')', async t => {
  const entered = deferred(), commit = deferred(), delivered = [], ops = [];
  const { deck, connector, events } = await setup(t, {
    async event(_guest, event) {
      delivered.push(event);
      if (delivered.length === 1) { entered.resolve(); await commit.promise; }
    },
    async act(op) { ops.push(op); return done('stopped'); },
  });
  const state = seq => connector.emit('notification', { server: 'paper', message: {
    method: 'mc.state', params: { body: 'h_pip', seq, data: {
      pos: { x: seq, y: 64, z: 0 }, owner: { player: 'p_owner', online: true } } } } });
  connector.emit('notification', { server: 'paper', message: {
    method: 'body.appeared', params: { body: 'h_pip', seq: 1,
      data: { owner: { player: 'p_owner', online: true } } },
  } });
  state(2);
  await entered.promise;
  state(3);
  deck.refresh();
  assert.equal(events.filter(e => e.type === 'state.update').at(-1).data.status.busy, false);
  const c = deck.controls, models = { ...c.getModels().selected, slow: 'two' };
  await c.setModels(models);
  assert.deepEqual(c.getModels().selected, models);
  const voiceChat = c.captureVoiceChat();
  if (stopQueued) {
    assert.equal((await voiceChat('Queued transcript')).accepted, true);
    assert.equal((await c.chat('Competing owner chat')).steering, true);
  } else {
    assert.equal((await c.chat('Queued owner turn')).accepted, true);
    assert.equal((await voiceChat('Competing transcript')).steering, true);
  }
  await assert.rejects(c.setModels(models), /active turn/);
  assert.throws(() => c.action('mc.query', { what: 'owner' }), /Stop before replacing/);
  assert.deepEqual(delivered.map(e => e.kind), ['world.observation']);
  let stopped;
  if (stopQueued) {
    stopped = c.cancel();
    await new Promise(setImmediate);
    assert.deepEqual(ops, ['mc.reply', 'mc.stop'], 'queued steering is acknowledged before Stop');
  }
  commit.resolve();
  if (stopped) assert.equal((await stopped).paused, true);
  await new Promise(setImmediate);
  assert.deepEqual(delivered.map(e => e.kind), stopQueued
    ? ['world.observation', 'host.cancel'] : ['world.observation', 'world.observation', 'user.request', 'user.steer']);
  const errors = events.filter(e => e.type === 'error').map(e => e.data.message);
  if (stopQueued) assert.deepEqual(errors, ['native product custody revoked', 'Turn ended: stopped_by_user']);
  else {
    assert.deepEqual(errors, ['Turn ended: no_progress']);
    assert.equal(JSON.parse(delivered[1].payload.wire_json).params.data.pos.x, 3);
  }
});

test('direct Follow reserves admission before receipt and until Stop, which retires its queued fence', async t => {
  const pending = deferred(), calls = []; let admit;
  const { deck } = await setup(t, { act: async (op, body, args, options) => {
    calls.push(op);
    if (op === 'mc.follow') { assert.equal(options.deadline_s, 60); admit = options.admit; return pending.promise; }
    return done('stopped');
  } });
  const c = deck.controls;
  assert.equal(c.action('mc.follow', { player: 'p_owner' }).accepted, true);
  assert.equal(admit()(), true);
  async function refused() {
    await assert.rejects(c.chat('Build here'), /busy/);
    assert.deepEqual(await c.selectHelper('h_dot'), {body:'h_dot'});
    assert.equal(admit()(), true, 'selection preserves Follow admission');
    await c.selectHelper('h_pip');
    await assert.rejects(c.setModels(c.getModels().selected), /Wait for the active turn/);
    assert.throws(() => c.action('mc.follow', { player: 'p_owner' }), /Stop before replacing/);
  }
  await refused();
  pending.resolve(done('started')); await new Promise(setImmediate);
  await refused(); // Follow's initial ACK is not task completion.
  assert.equal((await c.cancel()).paused, true);
  assert.equal(admit(), false);
  assert.equal((await c.chat('After Stop')).accepted, true);
  await new Promise(setImmediate);
  assert.deepEqual(calls, ['mc.follow', 'mc.stop']);
});

test('authoritative terminal failures release direct admission; uncertain mutation results do not', async t => {
  let receipt;
  const { deck } = await setup(t, { act: async () => receipt });
  for (const status of ['rejected', 'failed', 'stuck', 'cancelled', 'timed_out']) {
    receipt = { source: 'adapter', result: { status, code: 'terminal' } };
    deck.controls.action('mc.follow', { player: 'p_owner' }); await new Promise(setImmediate);
    assert.equal((await deck.controls.chat('Fresh turn')).accepted, true);
    await new Promise(setImmediate);
  }
  receipt = { source: 'local', result: { status: 'failed', code: 'uncertain' } };
  deck.controls.action('mc.follow', { player: 'p_owner' }); await new Promise(setImmediate);
  await assert.rejects(deck.controls.chat('No replay'), /busy/);
});

test('bootstrap rejects malformed configured identities before creating a host or state path', async () => {
  let booted = false;
  await assert.rejects(nativeDeck({ env: { CRAFTMAX_INIT: '1' }, directory: '/not-used',
    body: '../outside', owner: 'p_owner', createHost() { booted = true; } }), /identity/);
  assert.equal(booted, false);
});

test('late direct receipt after Stop cannot release a newer reservation', async t => {
  const old = deferred(); let count = 0, firstAdmission;
  const { deck } = await setup(t, { act: async (op, body, args, options) => {
    if (op === 'mc.stop') return done('stopped');
    if (++count === 1) { firstAdmission = options.admit; return old.promise; }
    return done('started');
  } });
  const c = deck.controls;
  c.action('mc.follow', { player: 'p_owner' });
  await c.cancel();
  assert.equal(firstAdmission(), false);
  c.action('mc.follow', { player: 'p_owner' }); await new Promise(setImmediate);
  old.resolve(done('arrived')); await new Promise(setImmediate);
  await assert.rejects(c.chat('Must still Stop'), /busy/);
  await c.cancel();
});

test('helper boot owns admission across awaits', async t => {
  const ready = deferred(); let boots = 0;
  const { deck, events } = await setup(t, { boot: async () => { if (++boots === 2) await ready.promise; } });
  const c = deck.controls, switching = c.selectHelper('h_dot');
  await new Promise(setImmediate);
  await assert.rejects(c.chat('Old helper must not start'), /busy/);
  await assert.rejects(c.selectHelper('h_dot'), /switch already in progress/);
  await assert.rejects(c.setModels(c.getModels().selected), /Wait for the active turn/);
  assert.throws(() => c.action('mc.follow', { player: 'p_owner' }), /Stop before replacing/);
  assert.equal(deck.products.get('h_pip').busy, false);
  ready.resolve();
  assert.deepEqual(await switching, { body: 'h_dot' });
  assert.equal(events.filter(e => e.type === 'chat.message').length, 0);
  assert.equal((await c.chat('New helper')).accepted, true);
  await new Promise(setImmediate);
  assert.equal(events.find(e => e.type === 'chat.message').data.body, 'h_dot');
});

test('foreign replacement state retires the product and cannot authorize Stop', async t => {
  const calls = [];
  const { deck, connector, events } = await setup(t, { act: async op => { calls.push(op); return done('stopped'); } });
  const product = deck.products.get('h_pip');
  const pending = deck.controls.cancel();
  connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  const notify = (method, data) => connector.emit('notification', { server: 'paper', message: {
    method, params: { body: 'h_pip', data } } });
  notify('body.appeared', { owner: { player: 'p_foreign', online: true } });
  notify('mc.state', { owner: { player: 'p_foreign', online: true, pos: { x: 99 } }, inventory: ['private'] });
  await assert.rejects(pending, /revoked/);
  assert.equal(events.filter(e => e.type === 'state.update').at(-1).data.state, null);
  assert.equal(product.closed, true);
  assert.equal(deck.products.has('h_pip'), false);
  await assert.rejects(deck.controls.cancel(), /not live/);
  assert.deepEqual(calls, []);
});

test('locally refused inventory read releases only its read reservation', async t => {
  const { deck } = await setup(t, { act: async () => ({ source: 'local', result: { status: 'failed', code: 'paced' } }) });
  deck.controls.action('mc.query', { what: 'inventory' });
  await new Promise(setImmediate);
  assert.equal((await deck.controls.chat('Still available')).accepted, true);
  await new Promise(setImmediate);
});

test('inventory receipt cannot overwrite a newer state delivered before its promise continuation', async t => {
  const pending = deferred();
  const { deck, connector, events } = await setup(t, { act: () => pending.promise });
  connector.receiptSequence = () => 2;
  const state = (seq, inventory) => connector.emit('notification', { server: 'paper', message: {
    method: 'mc.state', params: { body: 'h_pip', seq, data: {
      inventory, owner: { player: 'p_owner', online: true } } } } });
  state(1, ['old']);
  deck.controls.action('mc.query', { what: 'inventory' });
  pending.resolve({ source: 'adapter', result: { status: 'done', code: 'queried',
    evidence: { inventory: ['receipt'] } } });
  state(3, ['newer']);
  await new Promise(setImmediate);
  assert.deepEqual(events.filter(e => e.type === 'state.update').at(-1).data.state.data.inventory, ['newer']);
});

test('inventory query projects exact receipt until newer authoritative inventory or route change', async t => {
  const inventory = [{ item: 'minecraft:dirt', count: 3 }];
  const { deck, connector, events } = await setup(t, { act: async () => ({ source: 'adapter',
    result: { status: 'done', code: 'queried', evidence: { inventory } } }) });
  const state = (seq, data) => connector.emit('notification', { server: 'paper', message: {
    method: 'mc.state', params: { body: 'h_pip', seq, data } } });
  const projected = () => events.filter(e => e.type === 'state.update').at(-1).data.state.data.inventory;
  state(1, { inventory: [], owner: { player: 'p_owner', online: true } });
  deck.controls.action('mc.query', { what: 'inventory' });
  await new Promise(setImmediate);
  assert.deepEqual(projected(), inventory);
  deck.refresh(); assert.deepEqual(projected(), inventory);
  state(2, { inventory: [] }); assert.deepEqual(projected(), []);
  deck.controls.action('mc.query', { what: 'inventory' });
  await new Promise(setImmediate); assert.deepEqual(projected(), inventory);
  connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  deck.refresh(); assert.equal(events.filter(e => e.type === 'state.update').at(-1).data.state, null);
});

test('lost Follow stays fenced on its helper while a reconnect can work a sibling', async t => {
  const calls = [];
  const { deck, connector } = await setup(t, { act: async (op, body, _args, options) => {
    assert.equal(options.admit()(), true);
    calls.push([op, body]);
    if (op === 'mc.follow') return { source: 'local', result: { status: 'failed', code: 'uncertain' } };
    return done(op === 'mc.stop' ? 'stopped' : 'ok');
  } });
  const { controls } = deck, pip = 'h_pip', dot = 'h_dot';
  const reconnect = body => {
    connector.routes.set(body, { server: 'paper', generation: 2 });
    connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
      params: { body, seq: 1, data: { owner: { player: 'p_owner', online: true } } } } });
  };
  controls.action('mc.follow', { player: 'p_owner' });
  await new Promise(setImmediate);
  connector.routes.clear();
  connector.emit('transport-closed', { server: 'paper', generation: 1 });

  reconnect(dot);
  await controls.selectHelper(dot);
  assert.equal((await controls.chat('Work on Dot')).accepted, true);
  await new Promise(setImmediate);
  controls.action('mc.query', { what: 'inventory' });
  await new Promise(setImmediate);

  reconnect(pip);
  await controls.selectHelper(pip);
  await assert.rejects(controls.chat('Try Pip again'), /reconcile/);
  assert.throws(() => controls.action('mc.follow', { player: 'p_owner' }), /Stop before replacing/);
  assert.throws(() => controls.prewarm(), /reconcile/);
  assert.equal((await controls.cancel()).paused, true);
  assert.equal((await controls.chat('Pip after confirmed Stop')).accepted, true);
  assert.deepEqual(calls, [['mc.follow', pip], ['mc.query', dot], ['mc.stop', pip]]);
});

test('unsupported chat controls never persist or reach the guest and the next turn is admitted', async t => {
  const requests = [];
  const { deck, connector, events } = await setup(t, { event: async (_guest, event) => {
    if (event.kind === 'user.request') requests.push(event.payload.intent);
  } });
  const controls = deck.controls;
  for (const text of ['first\tsecond', 'first\rsecond', 'a\u007fb', 'a\u0085b', 'a\0b', 'a\ud800b']) {
    await assert.rejects(controls.chat(text), /Invalid native owner chat/);
  }
  connector.emit('notification', { server: 'paper', message: { method: 'mc.heard',
    params: { body: 'h_pip', seq: 1, data: { player: 'p_owner', text: 'First\tsecond' } } } });
  await new Promise(setImmediate);
  assert.deepEqual(requests, []);
  assert.equal(events.filter(e => e.type === 'chat.message').length, 0);
  const valid = 'First line\nSecond line 🌱';
  assert.equal((await controls.chat(valid)).accepted, true);
  await new Promise(setImmediate);
  assert.deepEqual(requests, [valid]);
  assert.deepEqual(events.filter(e => e.type === 'chat.message').map(e => e.data.text), [valid]);
});

test('Duplex retires the old server session after a helper switch and requires fresh speech', async t => {
  const { deck, events } = await setup(t);
  const handle = realtimeRoutes({ sidecar: { thread: 'admission' }, ...deck.controls,
    realtime: { mint: async () => ({ value: 'ephemeral', expires_at: Date.now() / 1000 + 60 }) } });
  async function post(path, data) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]),
      { method: 'POST', url: '/api/voice/' + path, headers: { 'content-type': 'application/json' } });
    let response;
    await handle(req, new EventEmitter(), (status, body) => { response = { status, body }; });
    return response;
  }
  const old = (await post('session', { consent: true })).body.id;
  const late = { session: old, id: 'late-transcript', text: 'Spoke to Pip before switching' };
  await assert.rejects(post('turn', { ...late, text: '\tLeading tab' }), /Invalid voice turn/);
  await deck.controls.selectHelper('h_dot');
  const refused = await post('turn', late);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'voice_session_ended');
  assert.match(refused.body.error, /Select Duplex again to rearm/);
  assert.equal((await post('turn', late)).body.code, 'voice_session_ended');
  assert.equal((await post('turn', { ...late, id: 'another-old-turn' })).status, 400);
  assert.equal(events.filter(e => e.type === 'chat.message').length, 0);

  const fresh = (await post('session', { consent: true })).body.id;
  const turn = { session: fresh, id: 'new-transcript', text: 'Hello Dot' };
  assert.equal((await post('turn', turn)).body.accepted, true);
  await assert.rejects(post('turn', turn), /already consumed/);
  assert.deepEqual(events.filter(e => e.type === 'chat.message').map(e => [e.data.body, e.data.text]),
    [['h_dot', 'Hello Dot']]);
});

test('mid-turn web, voice and heard adjustments echo immediately with steering state and snapshots', async t => {
  const entered = deferred(), commit = deferred(), delivered = [];
  const { deck, connector, events } = await setup(t, {
    async event(_guest, event) {
      delivered.push(event);
      if (event.kind === 'user.request') { entered.resolve(); await commit.promise; }
    },
  });
  const c = deck.controls;
  await c.chat('Build a square');
  await entered.promise;
  await assert.rejects(c.chat('x'.repeat(4097)), /Invalid native owner chat/);
  const voice = c.captureVoiceChat();
  assert.equal((await c.chat('Make the park five times larger')).steering, true);
  assert.equal((await voice('I said larger')).steering, true);
  connector.emit('notification', { server: 'paper', message: { method: 'mc.heard', params: {
    body: 'h_pip', seq: 1, data: { player: 'p_owner', text: 'Build here',
      owner_snapshot: { looking_at: { x: 9, y: 70, z: 0 } } } } } });
  // Heard input now crosses the real core IPC before its provider fallback.
  // Always release the held guest before teardown, including assertion failures.
  let messages;
  try {
    const deadline = Date.now() + 5000;
    const ownerMessages = () => events.filter(e => e.type === 'chat.message' && e.data.role === 'user');
    while (ownerMessages().length < 4 && Date.now() < deadline)
      await new Promise(resolve => setTimeout(resolve, 10));
    messages = ownerMessages().map(e => e.data);
    assert.deepEqual(messages.map(m => m.text), ['Build a square', 'Make the park five times larger', 'I said larger', 'Build here']);
    assert.ok(messages.slice(1).every(m => m.steering === true));
    assert.equal(delivered.filter(e => e.kind === 'user.steer').length, 0, 'guest commits serialized, UI never waits');
  } finally { commit.resolve(); }
  await new Promise(setImmediate);
  const steers = delivered.filter(e => e.kind === 'user.steer');
  assert.deepEqual(steers.map(e => e.payload.text), messages.slice(1).map(m => m.text));
  assert.equal(JSON.parse(steers[2].payload.owner_snapshot_json).looking_at.x, 9);
  assert.ok(steers.every(e => e.correlation_id === delivered.find(e => e.kind === 'user.request').correlation_id));
});

test('Stop discards steering waiting for initial request commit', async t => {
  const entered = deferred(), commit = deferred(), delivered = [];
  const { deck } = await setup(t, { async event(_guest, event) {
    delivered.push(event.kind);
    if (event.kind === 'user.request') { entered.resolve(); await commit.promise; }
  } });
  await deck.controls.chat('first');
  await entered.promise;
  assert.equal((await deck.controls.chat('second')).steering, true);
  const stopping = deck.controls.cancel();
  commit.resolve();
  assert.equal((await stopping).paused, true);
  assert.ok(!delivered.includes('user.steer'));
});

test('fatal pump failure discards queued owner chat instead of restarting it', async t => {
  const entered = deferred(), release = deferred(), requests = [];
  const { deck } = await setup(t, {
    async event(_guest, event) {
      if (event.kind !== 'user.request') return;
      requests.push(event.payload.intent);
      if (requests.length === 1) {
        entered.resolve(); await release.promise;
        throw Error('fatal native protocol fault');
      }
    },
  });
  assert.equal((await deck.controls.chat('first')).accepted, true);
  await entered.promise;
  assert.equal((await deck.controls.chat('queued')).steering, true);
  release.resolve();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(requests, ['first']);
  // Only a new explicit owner turn may recover the failed host.
  assert.equal((await deck.controls.chat('fresh')).accepted, true);
  await new Promise(setImmediate);
  assert.deepEqual(requests, ['first', 'fresh']);
});
