import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreMarketHarvest } from '../arenas/market-harvest-score.mjs';

const pos = (x, world = 'market') => ({ world, x, y: 64, z: 0 });
const stack = (slot, item, count) => ({ slot, item, count });
function fixture(bread = 4, hay = 2, wheat = 12) {
  const farmCells = Array.from({ length: 16 }, (_, i) => pos(i + 1));
  return {
    stallChest: pos(0), farmCells,
    containers: [{ position: pos(0), block: 'minecraft:chest', items: [
      ...(bread ? [stack(0, 'minecraft:bread', bread)] : []),
      ...(hay ? [stack(1, 'hay_block', hay)] : []),
    ] }],
    blocks: farmCells.slice(0, wheat).map((position) => ({ position, block: 'wheat', age: 0 })),
  };
}

test('exact thresholds pass with all subrewards; excess is capped', () => {
  assert.deepEqual(scoreMarketHarvest(fixture()), {
    pass: true, reward: 1,
    subRewards: { bread: 1, hayBales: 1, replantedWheat: 1 },
    counts: { bread: 4, hayBales: 2, replantedWheat: 12 },
  });
  const result = scoreMarketHarvest(fixture(64, 64, 16));
  assert.equal(result.reward, 1);
  assert.equal(result.counts.replantedWheat, 16);
});

test('empty/idle snapshot is below .5 and missing records earn zero', () => {
  const s = fixture(0, 0, 0);
  const result = scoreMarketHarvest(s);
  assert.equal(result.pass, false);
  assert.equal(result.reward, 0);
  s.containers = [];
  assert.deepEqual(scoreMarketHarvest(s), result);
  s.blocks = s.farmCells.map((position) => ({ position, block: 'air' }));
  assert.equal(scoreMarketHarvest(s).reward, 0, 'an empty farm is not replanting');
});

for (const [bread, hay, wheat, component, expected] of [
  [3, 2, 12, 'bread', 3 / 4], [4, 1, 12, 'hayBales', 1 / 2],
  [4, 2, 11, 'replantedWheat', 11 / 12],
]) {
  test(`one-short ${component} fails conjunction regardless of other rewards`, () => {
    const r = scoreMarketHarvest(fixture(bread, hay, wheat));
    assert.equal(r.pass, false);
    assert.equal(r.subRewards[component], expected);
    assert.ok(r.reward <= 0.85 && r.reward < 1);
  });
}

test('partial reward is the capped mean, not a pass', () => {
  const r = scoreMarketHarvest(fixture(2, 1, 6));
  assert.equal(r.reward, 0.5);
  assert.equal(r.pass, false);
});

test('only exact designated chest and vanilla bread/hay IDs count', () => {
  for (const change of [
    (s) => { s.containers[0].position = pos(99); },
    (s) => { s.containers[0].position = pos(0, 'other'); },
    (s) => { s.containers[0].block = 'barrel'; },
    (s) => { s.containers[0].items = [stack(0, 'wheat', 64), stack(1, 'hay_bale', 64)]; },
  ]) {
    const s = fixture(); change(s);
    const r = scoreMarketHarvest(s);
    assert.equal(r.pass, false);
    assert.equal(r.counts.bread, 0);
    assert.equal(r.counts.hayBales, 0);
  }
});

test('split stacks count once per slot; unrelated items and other containers do not help', () => {
  const s = fixture();
  s.containers[0].items = [stack(0, 'bread', 2), stack(1, 'bread', 2),
    stack(2, 'hay_block', 1), stack(3, 'minecraft:hay_block', 1), stack(4, 'stone', 64)];
  s.containers.push({ position: pos(99), block: 'chest', items: [stack(0, 'bread', 64)] });
  assert.deepEqual(scoreMarketHarvest(s).counts, { bread: 4, hayBales: 2, replantedWheat: 12 });
});

test('outside farm, wrong world and wrong crop cannot replace designated wheat', () => {
  for (const change of [
    (s) => { s.blocks[0].position = pos(99); },
    (s) => { s.blocks[0].position = pos(1, 'other'); },
    (s) => { s.blocks[0].block = 'carrots'; },
  ]) {
    const s = fixture(); change(s);
    const r = scoreMarketHarvest(s);
    assert.equal(r.counts.replantedWheat, 11);
    assert.equal(r.pass, false);
  }
});

test('duplicate cells, containers and slots reject, even when identical or irrelevant', () => {
  for (const change of [
    (s) => s.farmCells.push({ ...s.farmCells[0] }),
    (s) => s.blocks.push(structuredClone(s.blocks[0])),
    (s) => s.containers.push(structuredClone(s.containers[0])),
    (s) => s.containers[0].items.push(stack(0, 'bread', 64)),
    (s) => { s.blocks.push({ position: pos(99), block: 'air' }, { position: pos(99), block: 'air' }); },
  ]) {
    const s = fixture(); change(s);
    assert.throws(() => scoreMarketHarvest(s), /duplicate/);
  }
});

test('invalid stack counts and slot indexes cannot inflate rewards', () => {
  for (const count of [-1, 0, 1.5, NaN, Infinity, '4', null, 65, Number.MAX_SAFE_INTEGER]) {
    const s = fixture(); s.containers[0].items[0].count = count;
    assert.throws(() => scoreMarketHarvest(s), /slot\/count/);
  }
  for (const slot of [-1, 27, 0.5, '0', NaN, undefined]) {
    const s = fixture(); s.containers[0].items[0].slot = slot;
    assert.throws(() => scoreMarketHarvest(s), /slot\/count/);
  }
});

test('invalid schema, positions, IDs and wheat ages reject explicitly', () => {
  for (const s of [null, {}, [], { ...fixture(), blocks: null },
    { ...fixture(), farmCells: '12' }, { ...fixture(), containers: null }]) {
    assert.throws(() => scoreMarketHarvest(s), TypeError);
  }
  for (const change of [
    (s) => { s.stallChest.world = ''; },
    (s) => { s.stallChest.x = 0.5; },
    (s) => { s.farmCells[0].z = Infinity; },
    (s) => { s.farmCells.push(s.stallChest); },
    (s) => { s.containers[0].items[0].item = 'mod:bread'; },
    (s) => { s.blocks[0].block = null; },
    ...[undefined, -1, 8, 0.5, '0', NaN].map((age) => (s) => { s.blocks[0].age = age; }),
  ]) {
    const s = fixture(); change(s);
    assert.throws(() => scoreMarketHarvest(s), TypeError);
  }
});

test('growing designated wheat counts at all valid ages, without a history claim', () => {
  for (let age = 0; age <= 7; age++) {
    const s = fixture();
    s.blocks.forEach((cell) => { cell.age = age; });
    assert.equal(scoreMarketHarvest(s).pass, true);
  }
});

test('pure deterministic scoring neither mutates input nor attributes actors', () => {
  const s = fixture();
  s.actors = [{ id: 'untrusted', claimedBread: 99 }];
  const before = structuredClone(s);
  assert.deepEqual(scoreMarketHarvest(s), scoreMarketHarvest(s));
  assert.deepEqual(s, before);
  delete s.actors;
  assert.deepEqual(scoreMarketHarvest(s), scoreMarketHarvest(before));
  assert.deepEqual(scoreMarketHarvest(JSON.parse(JSON.stringify(s))), scoreMarketHarvest(s));
});
