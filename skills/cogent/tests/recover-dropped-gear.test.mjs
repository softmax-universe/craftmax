import test from 'node:test';
import assert from 'node:assert/strict';
import { createPolicy, policy } from '../recover-dropped-gear.js';
import { skills } from '../library.mjs';

// Synthetic authoritative host fixture, NOT a canonical-state producer or Paper.
function fixture() {
  const o = { task: { id: 'recover-1', params: { drop: 'drop-1', count: 1, timeout: 10 } }, sequence: 1,
    body: 'b_pip', app: 'minecraft', owner: { player: 'p_owner' } };
  const scope = { owner: 'p_owner', ownerEpoch: 'owner-1', world: 'world-a', worldEpoch: 'world-1', body: o.body,
    app: o.app, custodyEpoch: 'custody-1', stopEpoch: 'stop-1', presenceEpoch: 'presence-1', claimEpoch: 'claim-1' };
  const drop = { id: 'drop-1', owner: scope.owner, ownerEpoch: scope.ownerEpoch, world: scope.world, worldEpoch: scope.worldEpoch,
    revision: 'drop-revision-1', at: 1000, item: 'minecraft:diamond_pickaxe', components: '{enchanted:true,damage:12}', count: 1,
    pos: { x: 1, y: 64, z: 0 }, protected: false, reachable: true };
  const s = { ...scope, now: 1000, at: 1000, task: o.task.id, sequence: 1, online: true, stopped: false,
    pickupSupported: true, atomicAdmission: true, protected: false, completeCandidates: true,
    position: { x: 0, y: 64, z: 0 }, claim: { min: { x: -10, y: 60, z: -10 }, max: { x: 10, y: 70, z: 10 } },
    inventory: [], capacitySlot: 0, stackLimit: 1, drops: [drop] };
  const m = {}, run = createPolicy({ observe: () => s });
  const tick = () => { s.sequence = o.sequence; return run(o, m); };
  const finish = () => {
    o.sequence++; s.now++; s.at = s.now;
    o.act = { tag: m.action._tag, status: 'done', code: 'picked_up', note: '', evidence: { item: drop.item, count: 1, held: null } };
    s.inventory = [{ slot: 0, item: drop.item, components: drop.components, count: 1 }];
    s.receipt = { tag: o.act.tag, at: s.now, scope, drop: drop.id, revision: drop.revision,
      item: drop.item, components: drop.components, count: 1, before: [], after: structuredClone(s.inventory), slot: 0 };
    s.drops = [];
  };
  return { o, s, m, tick, finish, drop };
}

test('default export refuses canonical visible drops; no retrieval registration', () => {
  assert.match(policy({ entities: [{ kind: 'minecraft:item', item: 'minecraft:diamond_pickaxe' }], deathPosition: { x: 1, y: 64, z: 0 } }, {}).failed, /unavailable/);
  assert.equal(Object.hasOwn(skills, 'recover-dropped-gear'), false);
});
test('one attributed whole-drop pickup, exact component inventory receipt, immutable completion', () => {
  const f = fixture(), sent = f.tick();
  assert.deepEqual(sent.act, { kind: 'pickup', timeout: 10, tag: 'recover-1:1:1' });
  assert.deepEqual(f.tick(), {}); // pending: no replay
  f.finish();
  assert.deepEqual(f.tick(), { done: true, recovered: 1, drop: 'drop-1' });
  f.o.act.tag = 'duplicate';
  assert.deepEqual(f.tick(), { done: true, recovered: 1, drop: 'drop-1' });
});
for (const [label, change, error] of [
  ['foreign drop', f => { f.drop.owner = 'p_foreign'; }, /foreign_drop/],
  ['unknown attribution', f => { delete f.drop.ownerEpoch; }, /foreign_drop/],
  ['old death position is not attribution', f => { delete f.drop.owner; f.o.deathPosition = f.drop.pos; }, /foreign_drop/],
  ['stale drop', f => { f.drop.at = 0; f.s.now = 2001; f.s.at = 2001; }, /foreign_drop/],
  ['stale observation', f => { f.s.at = 0; f.s.now = 1001; }, /stale_observation/],
  ['future observation', f => { f.s.at = 1001; }, /stale_observation/],
  ['capacity', f => { f.s.inventory = [{ slot: 0, item: f.drop.item, components: f.drop.components, count: 1 }]; }, /capacity/],
  ['components mismatch', f => { f.s.inventory = [{ slot: 0, item: f.drop.item, components: 'other', count: 1 }]; }, /capacity/],
  ['protected region', f => { f.drop.protected = true; }, /not_reachable/],
  ['protected helper', f => { f.s.protected = true; }, /not_in_claim/],
  ['claim lost', f => { delete f.s.claim; }, /not_in_claim/],
  ['drop outside claim', f => { f.drop.pos.x = 11; }, /not_reachable/],
  ['out of reach', f => { f.drop.pos.x = 9; }, /not_reachable/],
  ['unknown reach', f => { delete f.drop.reachable; }, /not_reachable/],
  ['unsupported act', f => { f.s.pickupSupported = false; }, /unavailable/],
  ['no atomic dispatch fence', f => { f.s.atomicAdmission = false; }, /unavailable/],
  ['incomplete candidates', f => { f.s.completeCandidates = false; }, /unavailable/],
  ['nearby foreign candidate', f => { f.s.drops.push({ ...f.drop, id: 'foreign', owner: 'p_foreign' }); }, /unavailable/],
  ['offline owner', f => { f.s.online = false; }, /custody_lost/],
  ['Stop', f => { f.s.stopped = true; }, /custody_lost/],
  ['unknown world', f => { delete f.s.world; }, /custody_lost/],
  ['count cap', f => { f.o.task.params.count = 65; }, /invalid_goal/],
  ['partial drop', f => { f.o.task.params.count = 2; }, /invalid_goal/],
  ['timeout cap', f => { f.o.task.params.timeout = 31; }, /invalid_goal/],
]) test(`refuses ${label} before any act`, () => {
  const f = fixture(); change(f);
  const r = f.tick(); assert.match(r.failed, error); assert.equal(r.act, undefined);
  assert.deepEqual(f.tick(), r);
});
for (const [label, revoke] of [
  ['Stop', f => { f.s.stopEpoch = 'stop-2'; }],
  ['offline', f => { f.s.online = false; }],
  ['claim loss', f => { f.s.claimEpoch = 'claim-2'; }],
  ['custody loss', f => { f.s.custodyEpoch = 'custody-2'; }],
  ['owner ABA', f => { f.s.ownerEpoch = 'owner-2'; }],
  ['world ABA', f => { f.s.worldEpoch = 'world-2'; }],
  ['presence ABA', f => { f.s.presenceEpoch = 'presence-2'; }],
]) test(`${label} while pending fences late result forever`, () => {
  const f = fixture(); assert.ok(f.tick().act); revoke(f);
  const r = f.tick(); assert.equal(r.unknown, true); assert.match(r.failed, /custody_lost/);
  f.finish(); assert.deepEqual(f.tick(), r);
});
for (const [label, corrupt] of [
  ['duplicate/unmatched tag', f => { f.o.act.tag = 'older-tag'; }],
  ['missing host receipt', f => { delete f.s.receipt; }],
  ['foreign scope', f => { f.s.receipt.scope = { ...f.s.receipt.scope, worldEpoch: 'old' }; }],
  ['wrong drop', f => { f.s.receipt.drop = 'foreign'; }],
  ['wrong revision', f => { f.s.receipt.revision = 'old'; }],
  ['wrong components', f => { f.s.receipt.components = 'other'; }],
  ['wrong count', f => { f.o.act.evidence.count = 2; }],
  ['changed inventory', f => { f.s.inventory[0].count = 2; }],
  ['extra inventory delta', f => { f.s.receipt.after.push({ slot: 1, item: 'minecraft:dirt', components: '{}', count: 1 }); f.s.inventory = structuredClone(f.s.receipt.after); }],
  ['failed receipt', f => { f.o.act.status = 'failed'; }],
]) test(`unknown ${label} is terminal and never replays`, () => {
  const f = fixture(); f.tick(); f.finish(); corrupt(f);
  const r = f.tick(); assert.equal(r.unknown, true); assert.match(r.failed, /unknown_receipt/);
  f.o.act = undefined; assert.deepEqual(f.tick(), r);
});
test('pending without receipt expires and does not accept a late success', () => {
  const f = fixture(); f.tick(); f.s.now += 10000; f.s.at = f.s.now;
  const r = f.tick(); assert.equal(r.unknown, true); assert.match(r.failed, /budget_exhausted/);
  f.finish(); assert.deepEqual(f.tick(), r);
});
test('equivalent scope and slot key order preserves exact transaction identity', () => {
  const f = fixture(); f.tick(); f.finish();
  const reverse = value => Object.fromEntries(Object.entries(value).reverse());
  f.s.receipt.scope = reverse(f.s.receipt.scope);
  f.s.receipt.after = f.s.receipt.after.map(reverse);
  f.s.inventory = f.s.inventory.map(reverse);
  assert.equal(f.tick().done, true);
});
for (const [label, change] of [
  ['null inventory slot', f => { f.s.inventory = [null]; }],
  ['null drop', f => { f.s.drops = [null]; }],
]) test(`malformed ${label} latches before dispatch`, () => {
  const f = fixture(); change(f);
  const r = f.tick(); assert.ok(r.failed); assert.equal(r.act, undefined);
  assert.deepEqual(f.tick(), r);
});
for (const [label, change] of [
  ['null inventory slot', f => { f.s.inventory = [null]; }],
  ['null receipt slot', f => { f.s.receipt.after = [null]; }],
  ['null baseline slot', f => { f.s.receipt.before = [null]; }],
]) test(`malformed pending ${label} cannot revive on repair`, () => {
  const f = fixture(); f.tick(); f.finish(); const saved = structuredClone(f.s);
  change(f); const r = f.tick(); assert.equal(r.unknown, true);
  Object.assign(f.s, saved); assert.deepEqual(f.tick(), r);
});
test('host seam faults are unavailable, not canonical-state fallbacks', () => {
  const run = createPolicy({ observe: () => { throw Error('disconnected'); } });
  assert.match(run({}, {}).failed, /unavailable/);
});
