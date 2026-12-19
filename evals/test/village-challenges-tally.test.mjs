import test from 'node:test';
import assert from 'node:assert/strict';
import { tallyConstruction, MAX_PLOT_CELLS } from '../village-challenges/tally.mjs';
const AIR = 'minecraft:air', STONE = 'minecraft:stone', WOOD = 'minecraft:oak_planks';
const cell = (x, material, y = 0, z = 0) => ({ x, y, z, material });
function snapshot(cells = [], overrides = {}) {
  return { schemaVersion: 1, kind: 'trusted-snapshot', worldId: 'fixture-world',
    worldSnapshotSha256: 'a'.repeat(64),
    plot: { id: 'house', origin: [0, 0, 0], dimensions: [4, 1, 1] }, cells, ...overrides };
}
const target = () => snapshot([cell(0, STONE), cell(1, WOOD)]);

test('idle explicit air, partial and perfect observations retain exact numeric evidence', () => {
  const idle = tallyConstruction(target(), snapshot([0, 1, 2, 3].map(x => cell(x, AIR))));
  assert.deepEqual(idle.counts, { total: 4, exact: 0, matchingAir: 2, missing: 2, wrong: 0, extras: 0, unknown: 0 });
  const partial = tallyConstruction(target(), snapshot([cell(0, STONE), cell(1, STONE), cell(2, WOOD)]));
  assert.deepEqual(partial.counts, { total: 4, exact: 1, matchingAir: 0, missing: 0, wrong: 1, extras: 1, unknown: 1 });
  assert.deepEqual(partial.materials, [
    { material: WOOD, expected: 1, observed: 1, exact: 0, missing: 0, wrong: 1, extras: 1, unknown: 0 },
    { material: STONE, expected: 1, observed: 2, exact: 1, missing: 0, wrong: 0, extras: 0, unknown: 0 },
  ]);
  const perfect = tallyConstruction(target(), snapshot([cell(0, STONE), cell(1, WOOD), cell(2, AIR), cell(3, AIR)]));
  assert.deepEqual(perfect.counts, { total: 4, exact: 2, matchingAir: 2, missing: 0, wrong: 0, extras: 0, unknown: 0 });
  assert.equal(perfect.evidence, 'offline-trusted-snapshot-comparison');
  assert.equal(Object.hasOwn(perfect, 'complete'), false);
});

test('absent and explicitly null observations are unknown, not missing or air', () => {
  for (const cells of [[], [cell(0, null), cell(2, null)]]) {
    const result = tallyConstruction(target(), snapshot(cells));
    assert.deepEqual(result.counts, { total: 4, exact: 0, matchingAir: 0, missing: 0, wrong: 0, extras: 0, unknown: 4 });
    assert.equal(result.materials.reduce((sum, row) => sum + row.unknown, 0), 2);
  }
});

test('exact materials are not interchangeable and air aliases are not silently normalized', () => {
  const r = tallyConstruction(snapshot([cell(0, STONE)]), snapshot([cell(0, 'minecraft:cave_air')]));
  assert.equal(r.counts.wrong, 1);
  assert.equal(r.counts.missing, 0);
});

test('joint translation preserves counts; cells are world coordinates on all three axes', () => {
  const e = target(), o = snapshot([cell(0, STONE), cell(1, AIR), cell(3, WOOD)]);
  function translate(s) {
    const delta = [-110, 65, 200];
    return { ...s, plot: { ...s.plot, origin: delta },
      cells: s.cells.map(c => ({ ...c, x: c.x + delta[0], y: c.y + delta[1], z: c.z + delta[2] })) };
  }
  const a = tallyConstruction(e, o), b = tallyConstruction(translate(e), translate(o));
  assert.deepEqual(a.counts, b.counts);
  assert.deepEqual(a.materials, b.materials);
  assert.deepEqual(b.plot.origin, [-110, 65, 200]);
});

test('input order invariant, no mutation or retained output aliases', () => {
  const e = target(), o = snapshot([cell(0, STONE), cell(1, WOOD), cell(2, AIR), cell(3, WOOD)]);
  const before = structuredClone([e, o]);
  const r = tallyConstruction(e, o);
  assert.deepEqual(r, tallyConstruction({ ...e, cells: [...e.cells].reverse() }, { ...o, cells: [...o.cells].reverse() }));
  assert.deepEqual([e, o], before);
  r.plot.origin[0] = 99;
  assert.deepEqual([e, o], before);
});

for (const side of ['expected', 'observed']) {
  function reject(change, pattern) {
    const e = target(), o = snapshot();
    change(side === 'expected' ? e : o);
    assert.throws(() => tallyConstruction(e, o), pattern);
  }
  test(`${side}: rejects duplicate cells even with same material`, () => {
    reject(s => { s.cells = [cell(0, STONE), cell(0, STONE)]; }, /duplicate/);
  });
  for (const dimensions of [[0, 1, 1], [-1, 1, 1], [1.5, 1, 1], [1, 1], [1, 1, 1, 1], [Infinity, 1, 1], ['4', 1, 1]]) {
    test(`${side}: rejects dimensions ${JSON.stringify(dimensions)}`, () => reject(s => { s.plot.dimensions = dimensions; }, /dimensions/));
  }
  test(`${side}: rejects holes in each origin/dimension index`, () => {
    for (const field of ['origin', 'dimensions']) for (let i = 0; i < 3; i++) {
      reject(s => { delete s.plot[field][i]; }, new RegExp(field));
    }
  });
  test(`${side}: bounded region and cell array`, () => {
    reject(s => { s.plot.dimensions = [MAX_PLOT_CELLS + 1, 1, 1]; }, /region exceeds/);
    reject(s => { s.plot.dimensions = [Number.MAX_SAFE_INTEGER, 2, 2]; }, /region exceeds/);
    reject(s => { s.cells = Array(5).fill(cell(0, STONE)); }, /bounded array/);
  });
  test(`${side}: malformed coordinates, materials and provenance`, () => {
    reject(s => { s.cells = [cell(-1, STONE)]; }, /outside/);
    reject(s => { s.cells = [cell(4, STONE)]; }, /outside/);
    reject(s => { s.cells = [cell(0.5, STONE)]; }, /coordinates/);
    reject(s => { s.cells = [cell(0, 'stone')]; }, /material/);
    reject(s => { s.cells = [cell(0, undefined)]; }, /material/);
    reject(s => { s.cells = [null]; }, /object/);
    reject(s => { s.schemaVersion = 2; }, /schemaVersion/);
    reject(s => { s.kind = 'agent-completion'; }, /trusted-snapshot/);
    reject(s => { s.worldSnapshotSha256 = 'abc'; }, /hash/);
    reject(s => { s.worldId = ''; }, /worldId/);
    reject(s => { s.plot.origin = [0, NaN, 0]; }, /origin/);
    reject(s => { s.plot.origin = [Number.MAX_SAFE_INTEGER, 0, 0]; }, /endpoint/);
  });
}

test('expected unknown material is rejected', () => assert.throws(() => tallyConstruction(snapshot([cell(0, null)]), snapshot()), /material/));
for (const [name, change] of [
  ['world', s => { s.worldId = 'different'; }],
  ['snapshot', s => { s.worldSnapshotSha256 = 'b'.repeat(64); }],
  ['plot', s => { s.plot.id = 'different'; }],
  ['origin', s => { s.plot.origin = [1, 0, 0]; }],
  ['dimensions', s => { s.plot.dimensions = [5, 1, 1]; }],
]) test(`rejects ${name} provenance mismatch`, () => {
  const observed = snapshot(); change(observed);
  assert.throws(() => tallyConstruction(target(), observed), /provenance mismatch/);
});

test('full 4096-cell volume includes multi-axis air and unknown cells', () => {
  const plot = { id: 'cube', origin: [0, 0, 0], dimensions: [16, 16, 16] };
  const e = snapshot([cell(15, STONE, 15, 15)], { plot });
  const o = snapshot([cell(15, STONE, 15, 15), cell(0, AIR)], { plot });
  const r = tallyConstruction(e, o);
  assert.equal(r.counts.total, 4096);
  assert.equal(r.counts.exact, 1);
  assert.equal(r.counts.matchingAir, 1);
  assert.equal(r.counts.unknown, 4094);
  assert.equal(Object.values(r.counts).slice(1).reduce((a, b) => a + b), 4096);
});
