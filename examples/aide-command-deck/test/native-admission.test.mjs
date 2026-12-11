// Pure-Node deferred transport/host probes for native Deck admission.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const done = code => ({ source: 'adapter', result: { status: 'done', code } });
async function setup(t, { act, boot = async () => {} } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-admission-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), events = [];
  connector.routes = new Map(['h_pip', 'h_dot'].map(b => [b, { server: 'paper', generation: 1 }]));
  connector.act = act ?? (async () => done('stopped'));
  const deck = await nativeDeck({ env: { LLM_MODEL: 'one', CRAFTMAX_MODELS: 'one,two' }, directory,
    connector, body: 'h_pip', owner: 'p_owner',
    sidecar: { thread: 'admission', view: {}, emit(type, data) { events.push({ type, data }); }, projectPresence() {}, error(e) { throw Error(e.message); } },
    modelPort: { dispatch() { throw Error('unexpected model'); } },
    createHost: () => ({ boot, close() {}, trace: () => [], event: async () => {} }),
  });
  t.after(() => deck.close());
  for (const body of connector.routes.keys()) connector.emit('notification', { server: 'paper', message: {
    method: 'body.appeared', params: { body, data: { owner: { player: 'p_owner', online: true } } },
  } });
  return { deck, connector, events };
}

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
    await assert.rejects(c.selectHelper('h_dot'), /Stop active work/);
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
  await assert.rejects(c.selectHelper('h_dot'), /Stop active work/);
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

test('foreign replacement state is cleared and cannot authorize Stop, including a closed product', async t => {
  const calls = [];
  const { deck, connector, events } = await setup(t, { act: async op => { calls.push(op); return done('stopped'); } });
  const pending = deck.controls.cancel();
  connector.routes.set('h_pip', { server: 'paper', generation: 2 });
  const notify = (method, data) => connector.emit('notification', { server: 'paper', message: {
    method, params: { body: 'h_pip', data } } });
  notify('body.appeared', { owner: { player: 'p_foreign', online: true } });
  notify('mc.state', { owner: { player: 'p_foreign', online: true, pos: { x: 99 } }, inventory: ['private'] });
  await assert.rejects(pending, /revoked/);
  assert.equal(events.filter(e => e.type === 'state.update').at(-1).data.state, null);
  deck.products.get('h_pip').close();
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
