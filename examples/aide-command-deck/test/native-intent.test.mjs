// Pure Node: fake committed host, real native deck + Sidecar. Not Wasm/live-model/Paper proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';
import { Sidecar } from '../sidecar.mjs';

const mission = '7'.repeat(32);
const report = (status, intent_status, done, total = 3, phase = 'acting') => ({ type: 'product.report', guest: 'product',
  action: { id: 'a'.repeat(32), correlation_id: mission, args: { status, rounds: total, receipts: done, mission,
    intent: 'build me a small house', intent_status, progress: { done, total, unit: 'steps', phase } } } });

async function setup(t) {
  const script = { run: () => {} };
  const directory = mkdtempSync(join(tmpdir(), 'native-intent-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), sidecar = new Sidecar(), events = [];
  sidecar.pinThread('native-intent');
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  let emit;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'one' }, directory, connector, sidecar, body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch() { throw Error('unexpected inference'); } },
    createHud: () => ({ syncHud() {}, admitTurn() {}, invalidate() {}, close() {} }),
    createHost: options => { emit = options.onOutput; return { boot: async () => {}, close() {}, trace: () => events,
      async event(guest, event) { events.push({ guest, ...event }); if (guest === 'product' && event.kind === 'user.request') script.run(emit); } }; } });
  t.after(async () => { await deck.close(); sidecar.close(); });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  const say = async (run, text = 'build me a small house') => { script.run = run; await deck.controls.chat(text); await deck.products.get('h_pip').idle; };
  return { deck, sidecar, connector, events, say };
}
const slow = view => view.intent.inspectors.find(i => i.id === 'slow');

test('committed product.report projects one reconciled mission into the Deck view', async t => {
  const f = await setup(t);
  await f.say(emit => { for (const r of [report('planning', 'working', 0, 1, 'planning'),
    report('working', 'working', 1, 2), report('working', 'working', 2, 3)]) emit(r); });
  const s = slow(f.sidecar.view);
  assert.equal(s.status, 'working');
  assert.equal(s.intent, 'build me a small house');
  assert.deepEqual(s.progress, { done: 2, total: 3, unit: 'steps', phase: 'acting' });
  assert.equal(f.sidecar.view.intent.inspectors.find(i => i.id === 'factory').status, 'idle');
  assert.equal('tasks' in f.sidecar.view.intent, false);
  await f.say(emit => emit(report('answered', 'done', 3)), 'thanks');
  assert.equal(slow(f.sidecar.view).status, 'done');
  await f.say(emit => emit(report('working', 'working', 1)), 'again'); // a late report cannot reopen a completed mission
  assert.equal(slow(f.sidecar.view).status, 'done');
});

test('malformed reports never reach the projection', async t => {
  const f = await setup(t);
  const overrun = report('working', 'working', 1); overrun.action.args.progress = { done: 5, total: 3, unit: 'steps' };
  const bogus = report('working', 'bogus', 1);
  const noMission = report('working', 'working', 1); delete noMission.action.args.mission;
  await f.say(emit => { emit(overrun); emit(bogus); emit(noMission); });
  assert.equal(f.sidecar.view.intent, undefined);
});

test('body removal clears the IntentReport view', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  assert.equal(slow(f.sidecar.view).status, 'working');
  f.connector.routes.delete('h_pip');
  f.connector.emit('notification', { server: 'paper', message: { method: 'body.gone', params: { body: 'h_pip' } } });
  assert.equal(f.sidecar.view.intent, null);
});

test('world.surprise is accepted from the world source, routed to the product guest, and bad shapes refuse', async t => {
  const f = await setup(t);
  await f.say(() => {});
  const product = f.deck.products.get('h_pip');
  const deliver = (payload, seq, source = sources.world) => product.deliver({ source, kind: 'world.surprise', seq,
    correlation_id: mission, logical_time: seq, payload });
  await deliver({ reason: 'block_changed', key: '1,64,2' }, 1);
  const routed = f.events.filter(e => e.kind === 'world.surprise');
  assert.deepEqual(routed.map(e => [e.guest, e.source, e.payload]), [['product', sources.world, { reason: 'block_changed', key: '1,64,2' }]]);
  await assert.rejects(deliver({ reason: 'x', key: 'k' }, 2, sources.user), /ingress/);
  await assert.rejects(deliver({ reason: '', key: 'k' }, 3), /surprise/);
  await assert.rejects(deliver({ reason: 'x', key: 'k', extra: 1 }, 4), /surprise/);
  assert.equal(f.events.filter(e => e.kind === 'world.surprise').length, 1);
});
