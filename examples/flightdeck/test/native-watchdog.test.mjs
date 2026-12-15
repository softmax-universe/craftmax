// Native Deck end to end: a spinning zero-progress turn trips the watchdog; steady progress does not.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

const body = 'h_pip', owner = { player: 'p_owner', online: true, stop_epoch: 'epoch-1' };
const stopReceipt = { source: 'adapter', result: { status: 'done', code: 'stopped' } };

async function setup(t, changed, goto, code = 'arrived', status = 'done') {
  const directory = mkdtempSync(join(tmpdir(), 'native-watchdog-'));
  const connector = new EventEmitter(), calls = [], emitted = [], errors = [], guestEvents = [];
  connector.routes = new Map([[body, { server: 'paper', generation: 1 }]]);
  connector.act = async (op, target, args, options) => {
    const fence = options.admit();
    if (typeof fence === 'function' && !fence()) return { source: 'local', error: { code: 'not_found' } };
    calls.push({ op, args });
    if (op === 'mc.stop') return structuredClone(stopReceipt);
    return { source: 'adapter', result: { status, code,
      evidence: goto ? { pos: goto.pos() } : { changed: changed() } } };
  };
  let actions = 0, deck;
  t.after(async () => { await deck?.close(); rmSync(directory, { recursive: true, force: true }); });
  deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body, owner: owner.player,
    sidecar: { thread: 'native-watchdog', view: { goals: [], tasks: [] }, projectPresence() {},
      error: error => errors.push(error), emit: (type, data) => emitted.push({ type, data }) },
    modelPort: { dispatch: async () => { throw Error('unexpected model'); } },
    createHost: ({ onOutput }) => ({
      async boot() {}, close() {}, trace: () => [],
      async event(guest, event) {
        guestEvents.push(event.kind);
        if (event.kind === 'user.request' || event.kind === 'body.receipt') {
          if (actions >= 40) return;
          onOutput({ guest, type: 'minecraft.act', record_hash: 'a'.repeat(64),
            action: { id: String(++actions).padStart(32, '0'), correlation_id: event.correlation_id,
              args: { op: 'mc.goto', args_json: '{"x":1,"y":64,"z":1}' } } });
        }
      } }) });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body, seq: 1, data: { owner } } } });
  await new Promise(setImmediate);
  return { deck, calls, emitted, errors, guestEvents, actions: () => actions };
}
const settle = async predicate => { for (let i = 0; i < 200 && !predicate(); i++) await new Promise(r => setTimeout(r, 5)); };

test('native turn with 15 zero-change actions emits watchdog.stall and Stops the helper', { timeout: 5000 }, async t => {
  const f = await setup(t, () => 0);
  assert.equal((await f.deck.controls.chat('Build a tower')).accepted, true);
  await settle(() => f.emitted.some(e => e.type === 'watchdog.stall' && e.data.paused));
  const stalls = f.emitted.filter(e => e.type === 'watchdog.stall').map(e => e.data);
  assert.equal(stalls.at(-1).paused, true);
  assert.equal(stalls.at(-1).body, body);
  assert.ok(f.calls.some(c => c.op === 'mc.stop' && c.args.owner_stop_epoch === 'epoch-1'));
  assert.ok(f.actions() < 40, 'the spinning turn was cut off');
  assert.deepEqual(f.errors.map(e => e.terminal?.reason), ['no_progress']);
});

test('native turn with steady progress never stalls', { timeout: 5000 }, async t => {
  const f = await setup(t, () => 1);
  assert.equal((await f.deck.controls.chat('Build a tower')).accepted, true);
  await settle(() => f.actions() >= 40);
  assert.equal(f.actions(), 40);
  assert.deepEqual(f.emitted.filter(e => e.type === 'watchdog.stall'), []);
  assert.equal(f.calls.some(c => c.op === 'mc.stop'), false);
});

test('native goto that keeps arriving at the same position (no changed field) is a spin', { timeout: 5000 }, async t => {
  const f = await setup(t, undefined, { pos: () => ({ x: 1, y: 64, z: 1 }) });
  assert.equal((await f.deck.controls.chat('Walk')).accepted, true);
  await settle(() => f.emitted.some(e => e.type === 'watchdog.stall' && e.data.paused));
  assert.ok(f.emitted.some(e => e.type === 'watchdog.stall' && e.data.paused));
  assert.ok(f.actions() < 40);
});

test('native goto that keeps moving never stalls', { timeout: 5000 }, async t => {
  let n = 0;
  const f = await setup(t, undefined, { pos: () => ({ x: ++n, y: 64, z: 1 }) });
  assert.equal((await f.deck.controls.chat('Walk')).accepted, true);
  await settle(() => f.actions() >= 40);
  assert.equal(f.actions(), 40);
  assert.deepEqual(f.emitted.filter(e => e.type === 'watchdog.stall'), []);
});

test('native goto timeouts that each advance the helper never stall; repeated same-position timeouts do', { timeout: 5000 }, async t => {
  let n = 0;
  const moving = await setup(t, undefined, { pos: () => ({ x: ++n, y: 64, z: 1 }) }, 'timeout', 'timed_out');
  assert.equal((await moving.deck.controls.chat('Walk')).accepted, true);
  await settle(() => moving.actions() >= 40);
  assert.equal(moving.actions(), 40);
  assert.deepEqual(moving.emitted.filter(e => e.type === 'watchdog.stall'), []);
  const stuck = await setup(t, undefined, { pos: () => ({ x: 1, y: 64, z: 1 }) }, 'timeout', 'timed_out');
  assert.equal((await stuck.deck.controls.chat('Walk')).accepted, true);
  await settle(() => stuck.emitted.some(e => e.type === 'watchdog.stall' && e.data.paused));
  assert.ok(stuck.emitted.some(e => e.type === 'watchdog.stall' && e.data.paused));
});
