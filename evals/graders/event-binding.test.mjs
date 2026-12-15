import test from 'node:test';
import assert from 'node:assert/strict';
import { countPickups, requireCraft, samePosition, gradeRevisions } from './event-binding.mjs';

// Authored trusted fixtures only: no native capture/producer claim.
const binding = { session: 'audit-window', actor: 'player-one', connection: 'connection-one', policyRevision: 'revision-one' };
const scope = { session: binding.session, actor: binding.actor, connection: binding.connection };
const pos = { x: -4, y: 70, z: 8 };
const args = { world: 'overworld', pos };
const event = (id, op, at, patch = {}) => ({ ...binding, id, op, at, args: {}, result: { status: 'done' }, ...patch });
const pickup = (id = 'pickup', count = 11, patch = {}) => event(id, 'pickup', 1, {
  result: { status: 'done', evidence: { item: 'minecraft:cobblestone', count, source: { kind: 'natural', block: 'minecraft:stone' } } }, ...patch,
});
const place = (id = 'table', patch = {}) => event(id, 'place', 2, {
  args: { ...args, block: 'minecraft:crafting_table' }, result: { status: 'done', evidence: { source: 'actor' } }, ...patch,
});
const craft = (id = 'pickaxe', item = 'minecraft:stone_pickaxe', patch = {}) => event(id, 'craft', 3, {
  args, result: { status: 'done', evidence: { item, count: 1, table: { placementId: 'table' } } }, ...patch,
});
const trial = () => [pickup(), place(), craft(), craft('furnace', 'minecraft:furnace', { at: 4 })];
const picked = rows => countPickups(rows, binding);
const crafted = rows => requireCraft(rows, binding, 'minecraft:stone_pickaxe');

test('exact coordinates, including negatives and zero; no coercion/rounding/missing axes', () => {
  assert.equal(samePosition(pos, { ...pos }), true);
  assert.equal(samePosition({ x: 0, y: 0, z: 0 }, { x: -0, y: 0, z: 0 }), true);
  for (const bad of [null, {}, { x: -4, y: 70 }, { ...pos, x: '-4' }, { ...pos, z: 8.1 }, { ...pos, y: NaN }, { ...pos, x: Infinity }]) {
    assert.equal(samePosition(pos, bad), false);
    assert.equal(samePosition(bad, bad), false);
  }
});

test('trusted authored stone trial passes without mutating input and ignores record array order', () => {
  const rows = trial();
  const before = structuredClone(rows);
  assert.equal(picked(rows), 11);
  assert.equal(crafted(rows), true);
  assert.deepEqual(gradeRevisions(rows, scope), [{ ...binding, cobblestone: 11, stonePickaxe: true, furnace: true, passed: true }]);
  assert.deepEqual(gradeRevisions([...rows].reverse(), scope), gradeRevisions(rows, scope));
  assert.deepEqual(rows, before);
});

test('second player, wrong connection/session/revision excluded from all joins', () => {
  for (const key of Object.keys(binding)) {
    const foreign = { [key]: 'foreign' };
    assert.equal(picked([pickup('other', 100, foreign)]), 0, key);
    assert.equal(crafted([place('table', foreign), craft()]), false, `placement ${key}`);
    assert.equal(crafted([place(), craft('pickaxe', 'minecraft:stone_pickaxe', foreign)]), false, `craft ${key}`);
  }
});

test('give, player drops, placed stone, wrong item/block and absent provenance never count', () => {
  for (const patch of [
    { source: { kind: 'give', block: 'minecraft:stone' } },
    { source: { kind: 'player', block: 'minecraft:stone' } },
    { source: { kind: 'placed', block: 'minecraft:stone' } },
    { source: { kind: 'natural', block: 'minecraft:deepslate' } },
    { source: { kind: 'natural' } }, { source: null }, { source: {} },
    { item: 'minecraft:stone' }, { item: undefined },
    ...[0, -1, 1.1, '11', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1].map(count => ({ count })),
  ]) {
    const row = pickup();
    Object.assign(row.result.evidence, patch);
    assert.equal(picked([row]), 0, JSON.stringify(patch));
  }
  assert.equal(picked([pickup('one', 6), pickup('two', 5)]), 11);
  assert.equal(picked([pickup('missing', 11, { result: { status: 'done' } })]), 0);
  assert.equal(picked([pickup('refused', 11, { result: { ...pickup().result, status: 'refused' } })]), 0);
  assert.equal(gradeRevisions([pickup('short', 10), place(), craft(), craft('furnace', 'minecraft:furnace')], scope)[0].passed, false);
});

test('table provenance must identify an earlier same-actor placement at exact world/coordinates', () => {
  const c = craft();
  for (const p of [
    place('not-the-recorded-table'),
    place('table', { args: { ...args, world: 'nether', block: 'minecraft:crafting_table' } }),
    place('table', { args: { ...args, pos: { ...pos, x: pos.x + 1 }, block: 'minecraft:crafting_table' } }),
    place('table', { args: { ...args, block: 'minecraft:furnace' } }),
    place('table', { result: { status: 'done', evidence: { source: 'generated' } } }),
    place('table', { result: { status: 'done' } }),
    place('table', { result: { status: 'refused', evidence: { source: 'actor' } } }),
    place('table', { at: 3 }), place('table', { at: 4 }),
  ]) assert.equal(crafted([p, c]), false, JSON.stringify(p));
  assert.equal(crafted([c]), false);
  for (const table of [undefined, {}, { placementId: 'missing' }, { placementId: 1 }]) {
    assert.equal(crafted([place(), craft('c', 'minecraft:stone_pickaxe', { result: { status: 'done', evidence: { ...c.result.evidence, table } } })]), false);
  }
  for (const patch of [
    { args: { pos } }, { args: { world: 'overworld' } },
    { result: { status: 'done' } }, { result: { ...c.result, status: 'refused' } },
    { result: { status: 'done', evidence: { ...c.result.evidence, count: 0 } } },
  ]) assert.equal(crafted([place(), craft('c', 'minecraft:stone_pickaxe', patch)]), false);
  assert.equal(requireCraft([place(), c], binding, 'minecraft:furnace'), false);
});

test('a replacement table invalidates stale placement provenance, even foreign or generated', () => {
  const c = craft('pickaxe', 'minecraft:stone_pickaxe', { at: 5 });
  for (const patch of [{ actor: 'second-player' }, { result: { status: 'done', evidence: { source: 'generated' } } }, { at: 2 }]) {
    assert.equal(crafted([place(), place('replacement', { at: 4, ...patch }), c]), false);
  }
  assert.equal(crafted([place(), place('later', { at: 6, actor: 'second-player' }), c]), true);
});

test('two policy revisions receive independent grades; never pool stock/crafts/table', () => {
  const first = trial();
  first[0] = pickup('pickup', 6);
  const second = trial().map(row => ({ ...row, at: row.at + 10, id: `${row.id}-r2`, policyRevision: 'revision-two' }));
  for (const row of second.filter(r => r.op === 'craft')) row.result.evidence.table.placementId = 'table-r2';
  const rows = [...first, ...second, pickup('foreign', 100, { actor: 'second-player', policyRevision: 'foreign-revision' })];
  assert.deepEqual(gradeRevisions(rows, scope).map(r => [r.policyRevision, r.cobblestone, r.passed]), [
    ['revision-one', 6, false], ['revision-two', 11, true],
  ]);
  second[0].result.evidence.count = 5;
  assert.deepEqual(gradeRevisions([...first, ...second], scope).map(r => r.passed), [false, false]);
  second.splice(1, 1);
  assert.equal(gradeRevisions([...trial(), ...second], scope)[1].stonePickaxe, false);
});

test('duplicate IDs fail closed before filtering, including changed bindings', () => {
  for (const rows of [[pickup(), pickup()], [place(), craft('table')], [pickup(), pickup('pickup', 1, { actor: 'foreign' })]]) {
    assert.throws(() => picked(rows), /duplicate event ID/);
    assert.throws(() => crafted(rows), /duplicate event ID/);
    assert.throws(() => gradeRevisions(rows, scope), /duplicate event ID/);
  }
});

test('missing/malformed bindings and canonical envelope fields reject instead of guessing', () => {
  for (const key of Object.keys(binding)) {
    for (const value of [undefined, null, '', ' ', 0, {}, []]) {
      assert.throws(() => picked([pickup('bad', 11, { [key]: value })]), /binding/);
      assert.throws(() => countPickups([], { ...binding, [key]: value }), /binding/);
      assert.throws(() => requireCraft([], { ...binding, [key]: value }, 'minecraft:furnace'), /binding/);
    }
  }
  for (const patch of [{ id: '' }, { at: -1 }, { at: '1' }, { op: 'mc.pickup' }, { result: null }, { result: {} }, { args: [] }]) {
    assert.throws(() => picked([pickup('bad', 11, patch)]), /malformed/);
  }
  assert.throws(() => picked(null), /array/);
  assert.throws(() => gradeRevisions([], {}), /scope/);
  assert.throws(() => requireCraft([], binding, ''), /item/);
  assert.throws(() => picked([pickup('a', Number.MAX_SAFE_INTEGER), pickup('b', 1)]), /overflow/);
  assert.deepEqual(gradeRevisions([], scope), []);
  assert.equal(crafted([]), false);
});
