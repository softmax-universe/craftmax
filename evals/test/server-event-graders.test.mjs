import test from 'node:test';
import assert from 'node:assert/strict';
import {samePosition, countPickups, requireCraft, groupEventsByBinding, gradeStoneTrial, STONE_TRIAL_BOUNDS} from '../graders/stone-trial.mjs';

// Authored offline server-event fixtures, not captured Paper/production evidence.
const bound = {actor: 'Pip', connection: 'connection-1', policyRevision: 'revision-1'};
const pos = {x: -2, y: 64, z: 3};
const event = (id, kind, payload, binding = bound) => ({id, ...binding, kind: `minecraft.survival.${kind}`, payload});
const broken = (id, dropIds, binding) => event(id, 'stone_broken', {
  block: 'stone', item: 'cobblestone', dropIds, count: dropIds.length,
}, binding);
const pickup = (id, dropIds, total, binding) => event(id, 'cobblestone_collected', {
  item: 'cobblestone', dropIds, count: dropIds.length, total,
}, binding);
const table = (id = 1, binding) => event(id, 'table_placed', {position: {...pos}}, binding);
const craft = (id = 2, item = 'stone_pickaxe', binding) => event(id, 'crafted', {
  item, recipe: `minecraft:${item}`, count: 1, inventoryBefore: 0, inventoryAfter: 1, position: {...pos},
}, binding);
const drops = Array.from({length: 11}, (_, i) => `natural-drop-${i}`);
const pickups = () => [broken(1, drops.slice(0, 6)), pickup(2, drops.slice(0, 6), 6),
  broken(3, drops.slice(6)), pickup(4, drops.slice(6), 11)];
const passes = events => countPickups(events) >= 11
  && requireCraft(events, 'stone_pickaxe') && requireCraft(events, 'furnace');
const trial = () => [...pickups(), table(5), craft(6), craft(7, 'furnace')];

function freeze(value) {
  if (value && typeof value === 'object') { Object.freeze(value); for (const v of Object.values(value)) freeze(v); }
  return value;
}

test('samePosition uses exact safe integer block coordinates', () => {
  assert.equal(samePosition(pos, {...pos, ignored: 'extra'}), true);
  assert.equal(samePosition({x: 0, y: 0, z: 0}, {x: -0, y: 0, z: 0}), true);
  for (const bad of [null, undefined, [], {}, 'position', {...pos, x: '-2'}, {...pos, y: 64.1},
    {...pos, x: NaN}, {...pos, z: Infinity}, {...pos, x: Number.MAX_SAFE_INTEGER + 1}, {...pos, z: 4}]) {
    assert.equal(samePosition(pos, bad), false);
    assert.equal(samePosition(bad, pos), false);
  }
});

test('same-binding eleven cobble pickups and two crafts pass without mutation or IO', () => {
  const events = freeze(trial()), before = structuredClone(events);
  assert.equal(countPickups(events), 11);
  assert.equal(requireCraft(events, 'stone_pickaxe').id, 6);
  assert.equal(requireCraft(events, 'furnace').id, 7);
  assert.ok(passes(events));
  assert.deepEqual(events, before);
  const result = requireCraft(events, 'furnace'); result.payload.position.x = 100;
  assert.deepEqual(events, before);
});

test('empty/no-evidence streams do not fabricate success', () => {
  assert.equal(countPickups([]), 0);
  assert.deepEqual(groupEventsByBinding([]), []);
  assert.throws(() => requireCraft([], 'stone_pickaxe'), /No stone_pickaxe craft/);
  assert.equal(countPickups([table()]), 0);
});

test('give, second-player drops, unknown origins and repeated pickups cannot count', () => {
  for (const events of [
    [pickup(1, ['give-drop'], 1)],
    [event(1, 'player_dropped', {dropIds: ['player-drop']}), pickup(2, ['player-drop'], 1)],
    [broken(1, ['a']), pickup(2, ['b'], 1)],
    [broken(1, ['a']), pickup(2, ['a'], 1), pickup(3, ['a'], 2)],
    [broken(1, ['a']), broken(2, ['a'])],
    [broken(1, ['a', 'a'])],
    [broken(1, ['a']), pickup(2, ['a', 'a'], 2)],
    [pickup(1, ['a'], 1), broken(2, ['a'])],
  ]) assert.throws(() => countPickups(events), /unique natural stone drop/);
});

test('malformed drop records and inconsistent totals fail closed', () => {
  for (const [field, value] of [['block', 'cobblestone'], ['item', 'stone'], ['dropIds', []],
    ['dropIds', 'a'], ['dropIds', [null]], ['dropIds', [' ']], ['count', 0], ['count', '1']]) {
    const row = broken(1, ['a']); row.payload[field] = value;
    assert.throws(() => countPickups([row]));
  }
  for (const total of [0, 2, '1', null, undefined, NaN]) {
    assert.throws(() => countPickups([broken(1, ['a']), pickup(2, ['a'], total)]), /totals/);
  }
});

test('generated, other-player, wrong-position and later tables fail requireCraft', () => {
  assert.throws(() => requireCraft([craft()], 'stone_pickaxe'));
  assert.throws(() => requireCraft([table(1, {...bound, actor: 'other'}), craft()], 'stone_pickaxe'), /Mixed/);
  const moved = table(); moved.payload.position.z++;
  for (const events of [[moved, craft()], [craft(1), table(2)]]) {
    assert.throws(() => requireCraft(events, 'stone_pickaxe'), /placed table/);
  }
});

test('craft recipe, count, inventory delta and valid position are all required', () => {
  for (const [key, value] of [['recipe', 'minecraft:furnace'], ['count', 2], ['count', '1'],
    ['inventoryBefore', 1], ['inventoryAfter', 0], ['inventoryAfter', '1'], ['position', {}]]) {
    const row = craft(); row.payload[key] = value;
    assert.throws(() => requireCraft([table(), row], 'stone_pickaxe'));
  }
  assert.throws(() => requireCraft([table(), craft()], 'furnace'));
  assert.throws(() => requireCraft([table(), craft()], 'minecraft:stone_pickaxe'), /unnamespaced/);
});

for (const field of ['actor', 'connection', 'policyRevision']) {
  test(`mixed ${field} cannot assemble pickup origins, table/craft or a whole pass`, () => {
    const other = {...bound, [field]: `${bound[field]}-other`};
    assert.throws(() => countPickups([broken(1, ['a']), pickup(2, ['a'], 1, other)]), /Mixed/);
    assert.throws(() => requireCraft([table(), craft(2, 'stone_pickaxe', other)], 'stone_pickaxe'), /Mixed/);
    const events = trial(); events.at(-1)[field] = other[field];
    assert.throws(() => passes(events), /Mixed/);
    // Even an irrelevant event from another binding invalidates a direct grade.
    assert.throws(() => countPickups([...pickups(), event(5, 'noise', {}, other)]), /Mixed/);
    const groups = groupEventsByBinding(events);
    assert.equal(groups.length, 2);
    assert.throws(() => passes(groups[0].events));
    assert.equal(countPickups(groups[1].events), 0);
  });
  test(`missing/blank/invalid ${field} is not an implicit binding`, () => {
    for (const value of [undefined, null, '', ' ', 1, {}, []]) {
      const row = table(); row[field] = value;
      for (const grade of [groupEventsByBinding, countPickups, es => requireCraft(es, 'stone_pickaxe')]) {
        assert.throws(() => grade([row]), /binding/);
      }
    }
  });
}

test('mid-session swap reports separate revision grades and detached copies', () => {
  const first = trial(), nextBinding = {...bound, policyRevision: 'revision-2'};
  const second = [broken(8, ['new'], nextBinding), pickup(9, ['new'], 1, nextBinding)];
  const events = freeze([...first, ...second]);
  const report = groupEventsByBinding(events).map(group => ({...group.binding, pickups: countPickups(group.events)}));
  assert.deepEqual(report, [{...bound, pickups: 11}, {...nextBinding, pickups: 1}]);
  const groups = groupEventsByBinding(events); groups[0].events[0].payload.dropIds.push('mutated');
  groups[0].binding.actor = 'mutated';
  assert.equal(events[0].payload.dropIds.length, 6);
  assert.equal(events[0].actor, 'Pip');
});

test('tuple keys do not collide and interleaved bindings retain per-group order', () => {
  const a = {actor: 'a:b', connection: 'c', policyRevision: 'd'};
  const b = {actor: 'a', connection: 'b:c', policyRevision: 'd'};
  const groups = groupEventsByBinding([table(1, a), table(2, b), craft(3, 'furnace', a)]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].events.map(e => e.id), [1, 3]);
  assert.equal(requireCraft(groups[0].events, 'furnace').id, 3);
});

test('invalid stream shape, duplicate/unordered IDs and malformed records fail closed', () => {
  for (const events of [null, {}, [null], [table(), table()], [table(2), craft(1)],
    [table(-1)], [table(1.5)], [table(Number.MAX_SAFE_INTEGER + 1)],
    [{...table(), payload: null}], [{...table(), payload: []}], [{...table(), kind: ''}]]) {
    for (const grade of [groupEventsByBinding, countPickups, es => requireCraft(es, 'stone_pickaxe')]) {
      assert.throws(() => grade(events));
    }
  }
});

test('stone trial reports eleven natural pickups plus both crafts, never physical proof', () => {
  const result = gradeStoneTrial(trial());
  assert.deepEqual(result, [{...bound, pickups: 11,
    crafts: {stone_pickaxe: true, furnace: true}, passed: true,
    evidence: 'fixture-offline', producer: 'unknown'}]);
  assert.deepEqual(gradeStoneTrial([]), []);
  for (const missing of ['stone_pickaxe', 'furnace']) {
    const rows = trial().filter(row => row.payload.item !== missing);
    assert.equal(gradeStoneTrial(rows)[0].passed, false);
  }
  const ten = trial();
  ten[2].payload.dropIds.pop(); ten[2].payload.count--;
  ten[3].payload.dropIds.pop(); ten[3].payload.count--; ten[3].payload.total--;
  assert.equal(gradeStoneTrial(ten)[0].passed, false);
});

test('policy swap yields separate failing grades, not a joined success', () => {
  const next = {...bound, policyRevision: 'revision-2'};
  const rows = [...pickups(), table(5, next), craft(6, 'stone_pickaxe', next), craft(7, 'furnace', next)];
  const grades = gradeStoneTrial(rows);
  assert.equal(grades.length, 2);
  assert.deepEqual(grades.map(g => [g.policyRevision, g.pickups, g.passed]),
    [['revision-1', 11, false], ['revision-2', 0, false]]);
  assert.throws(() => requireCraft(rows, 'stone_pickaxe'), /Mixed/);
});

test('foreign origins cannot cross a report binding boundary', () => {
  for (const field of ['actor', 'connection', 'policyRevision']) {
    const rows = trial(); rows[0][field] += '-other';
    assert.throws(() => gradeStoneTrial(rows), /unique natural stone drop/);
  }
});

test('latest table placement fences foreign ownership and revision replacement', () => {
  for (const field of ['actor', 'connection', 'policyRevision']) {
    const other = {...bound, [field]: `${bound[field]}-other`};
    const rows = [...pickups(), table(5), table(6, other), craft(7), craft(8, 'furnace')];
    assert.equal(gradeStoneTrial(rows)[0].passed, false);
    assert.deepEqual(gradeStoneTrial(rows)[0].crafts, {stone_pickaxe: false, furnace: false});
    const reclaimed = [...rows.slice(0, 6), table(7), craft(8), craft(9, 'furnace')];
    assert.equal(gradeStoneTrial(reclaimed)[0].passed, true);
    const elsewhere = structuredClone(rows); elsewhere[5].payload.position.x++;
    assert.equal(gradeStoneTrial(elsewhere)[0].passed, true);
  }
});

test('bounded malformed inputs refuse before grading', () => {
  assert.throws(() => gradeStoneTrial(Array(STONE_TRIAL_BOUNDS.maxEvents + 1).fill(null)), /bounded/);
  const ids = Array.from({length: STONE_TRIAL_BOUNDS.maxDropIds + 1}, (_, i) => `d${i}`);
  assert.throws(() => gradeStoneTrial([broken(1, ids)]), /one cobblestone/);
  for (const rows of [[...trial(), {...table(8), actor: null}], [...trial(), {...table(8), id: 7}]]) {
    assert.throws(() => gradeStoneTrial(rows));
  }
  assert.throws(() => gradeStoneTrial([{...table(), payload: {huge: 'x'.repeat(1025)}}]), /bounded/);
  const cyclic = table(); cyclic.payload.self = cyclic;
  assert.throws(() => gradeStoneTrial([cyclic]), /bounded/);
});
