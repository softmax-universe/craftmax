import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../keep-loadout.js';
const stack = (count, components = '', item = 'minecraft:torch') => ({ item, components, count });
function observation(stacks = [stack(6)], targets = [stack(8)]) {
  const o = { app: 'app', body: 'h_body', world: 'world', expectedOwner: 'p_owner', connected: true,
    owner: { player: 'p_owner', online: true, stop_epoch: 's1', presence_epoch: 'p1' },
    now: 10000, observedAt: 10000, sequence: 1, truncated: false, bodyTask: null,
    task: { id: 'loadout', params: { targets } } };
  o.carried = { complete: true, observedAt: o.observedAt, sequence: o.sequence,
    scope: JSON.stringify([o.app, o.body, o.world, o.owner.player, o.owner.stop_epoch, o.owner.presence_epoch, o.task.id]), stacks };
  return o;
}
function check(o, m = {}) {
  const before = structuredClone(o), r = policy(o, m);
  assert.equal(r.act, undefined); assert.deepEqual(o, before); return r;
}
test('sufficient, insufficient, partial and split carried stock give explicit deficits', () => {
  for (const [stacks, have, missing] of [[[stack(8)], 8, 0], [[], 0, 8], [[stack(3)], 3, 5], [[stack(4), stack(5)], 9, 0]]) {
    const r = check(observation(stacks));
    assert.deepEqual(r.deficits, [{ ...stack(8), have, missing }]);
    assert.equal(r.done === true, missing === 0);
    if (missing) assert.equal(r.need, 'acquisition_required');
  }
});
test('multiple targets preserve order, exact component bytes and surplus without dropping', () => {
  const named = '{"minecraft:custom_name":"Kit"}';
  const r = check(observation([stack(64), stack(2, named)], [stack(8), stack(3, named)]));
  assert.deepEqual(r.deficits, [{ ...stack(8), have: 64, missing: 0 }, { ...stack(3, named), have: 2, missing: 1 }]);
  assert.equal(r.done, undefined);
});
test('component mismatch never satisfies plain or named targets', () => {
  for (const [stock, target] of [['named', ''], ['', 'named'], ['{"a":1,"b":2}', '{"b":2,"a":1}']]) {
    const r = check(observation([stack(64, stock)], [stack(1, target)]));
    assert.equal(r.deficits[0].have, 0); assert.equal(r.deficits[0].missing, 1);
  }
});
test('zero targets are explicit no-op thresholds; negative, fractional and overlarge targets refuse', () => {
  assert.equal(check(observation([], [stack(0)])).done, true);
  for (const count of [-1, 65, 1.5, NaN, Infinity, '1', null]) {
    const r = check(observation([], [stack(count)])); assert.match(r.failed, /invalid_targets/); assert.equal(r.deficits, undefined);
  }
  for (const targets of [[], Array.from({ length: 17 }, (_, n) => stack(n, String(n))), [stack(1), stack(2)], [{ item: 'torch', count: 1, components: '' }], [{ item: 'minecraft:torch', count: 1 }]]) assert.match(check(observation([], targets)).failed, /invalid_targets/);
});
for (const [label, change] of [
  ['missing inventory', o => delete o.carried], ['stale', o => o.now += 5001],
  ['future', o => o.now--], ['missing clock', o => delete o.now], ['missing observation time', o => delete o.observedAt],
  ['partial snapshot', o => o.carried.complete = false], ['truncated', o => o.truncated = true],
  ['missing truncation flag', o => delete o.truncated], ['query not bound to state', o => o.carried.sequence++],
  ['query time not bound to state', o => o.carried.observedAt--], ['foreign stock', o => o.carried.scope = 'foreign'],
  ['missing components', o => delete o.carried.stacks[0].components], ['bad count', o => o.carried.stacks[0].count = -1],
  ['oversized stock', o => o.carried.stacks = Array.from({ length: 257 }, () => stack(1))],
]) test(`unknown stock: ${label}; remembered/material-only totals cannot fill it`, () => {
  const m = {}, o = observation([stack(8)]); check(o, m); change(o); o.items = { 'minecraft:torch': 64 };
  const r = check(o, m); assert.equal(r.unknown, true); assert.match(r.failed, /unknown_stock/); assert.equal(r.done, undefined); assert.equal(r.deficits, undefined);
});
for (const [label, change] of [
  ['Stop', o => o.owner.stop_epoch = 's2'], ['presence', o => o.owner.presence_epoch = 'p2'],
  ['offline', o => o.owner.online = false], ['owner', o => o.owner.player = 'p_foreign'],
  ['body', o => o.body = 'h_other'], ['world', o => o.world = 'other'], ['app', o => o.app = 'other'],
  ['task', o => o.task.id = 'other'], ['disconnect', o => o.connected = false],
  ['unknown world', o => delete o.world], ['missing epoch', o => delete o.owner.stop_epoch],
]) test(`${label} fences every result, including already-sufficient and restored ABA state`, () => {
  const m = {}, initial = observation([stack(8)]); check(initial, m);
  const o = structuredClone(initial); change(o);
  const r = check(o, m); assert.match(r.failed, /custody_changed/); assert.equal(r.deficits, undefined); assert.equal(r.done, undefined);
  assert.match(check(initial, m).failed, /custody_changed/);
});
test('first call foreign owner and missing scope refuse even sufficient or zero targets', () => {
  for (const change of [o => o.expectedOwner = 'p_other', o => delete o.expectedOwner, o => delete o.world]) {
    const o = observation([], [stack(0)]); change(o); assert.match(check(o).failed, /custody_changed/);
  }
});
test('changed targets require a new owner invocation', () => {
  const m = {}, o = observation(); check(o, m); o.task.params.targets[0].count++;
  assert.match(check(o, m).failed, /targets_changed/);
});
test('no capability authorizes invented acquisition, dropping, transfers or equipment', () => {
  for (const advertisedOps of [[], ['mc.craft'], ['mc.pickup', 'mc.take', 'mc.store', 'mc.give', 'mc.equip', 'mc.drop']]) {
    const o = observation(); o.advertisedOps = advertisedOps;
    assert.equal(check(o).need, 'acquisition_required');
  }
});
for (const marker of ['act', 'outcomeUnknown', 'bodyTask']) test(`late receipt uncertainty: ${marker} cannot satisfy or revive`, () => {
  const m = {}, o = observation([stack(8)]);
  o[marker] = marker === 'outcomeUnknown' ? true : { tag: 'late', status: 'done', evidence: { item: 'minecraft:torch', count: 64 } };
  assert.equal(check(o, m).unknown, true); delete o[marker];
  assert.match(check(o, m).failed, /outcome_unknown/);
});
test('new fresh observations recalculate, never crediting a receipt or prior arithmetic', () => {
  const o = observation(), m = {}; assert.equal(check(o, m).deficits[0].missing, 2);
  o.now++; o.observedAt++; o.sequence++; o.carried.observedAt++; o.carried.sequence++; o.carried.stacks = [stack(7)];
  assert.equal(check(o, m).deficits[0].missing, 1);
  o.now++; o.observedAt++; o.sequence++; o.carried.observedAt++; o.carried.sequence++; o.carried.stacks = [stack(8)];
  assert.equal(check(o, m).done, true);
});
test('invalid target transitions permanently fence an established invocation', () => {
  for (const targets of [undefined, [], [stack(65)], Array(1)]) {
    const m = {}, initial = observation([stack(8)]); check(initial, m);
    const changed = structuredClone(initial); changed.task.params.targets = targets;
    assert.match(check(changed, m).failed, /targets_changed/);
    assert.match(check(initial, m).failed, /targets_changed/);
  }
});
test('newer unknown inventory advances observation ordering independently of stock', () => {
  for (const change of [o => delete o.carried, o => o.carried.complete = false, o => o.truncated = true]) {
    const m = {}, initial = observation([stack(8)]); check(initial, m);
    const newer = structuredClone(initial); newer.now++; newer.observedAt++; newer.sequence++;
    newer.carried.observedAt++; newer.carried.sequence++; change(newer);
    assert.equal(check(newer, m).unknown, true);
    initial.now = newer.now + 1;
    assert.equal(check(initial, m).unknown, true);
    const fresh = observation([stack(8)]); fresh.now += 2; fresh.observedAt += 2;
    fresh.sequence = fresh.carried.sequence = 3; fresh.carried.observedAt = fresh.observedAt;
    assert.equal(check(fresh, m).done, true);
  }
});
test('sparse target and stock arrays refuse without throwing or claiming completion', () => {
  assert.match(check(observation([], Array(1))).failed, /invalid_targets/);
  const r = check(observation(Array(1))); assert.equal(r.unknown, true);
  assert.equal(r.done, undefined); assert.equal(r.deficits, undefined);
});
test('rollback and contradictory same-sequence stock are unknown', () => {
  const o = observation(), m = {}; check(o, m); o.carried.stacks[0].count++;
  assert.match(check(o, m).failed, /contradictory/);
  const next = observation(), mem = {}; next.sequence = next.carried.sequence = 2; check(next, mem);
  next.sequence = next.carried.sequence = 1; assert.equal(check(next, mem).unknown, true);
});
