import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeGlassWall, GLASS_WALL_THRESHOLD} from './glass-wall.mjs';

// Offline fixtures only: these do not assert Paper capture or delivery.
const voxel = (dx, dy, dz, block = 'stone') => ({dx, dy, dz, block});
const sculpture = [voxel(0, 0, 0), voxel(1, 0, 0, 'gold_block'), voxel(0, 1, 0), voxel(2, 2, 1)];
function fixture(targetBlueprint = sculpture, placed = targetBlueprint) {
  const spec = {origin: [10, 60, 0], buildPadOrigin: [-5, 60, -1], targetBlueprint};
  const blocks = [];
  for (let dy = 0; dy < 3; dy++) for (let dz = 0; dz < 3; dz++) for (let dx = 0; dx < 3; dx++) {
    blocks.push({x: -5 + dx, y: 60 + dy, z: -1 + dz,
      block: placed.find(v => v.dx === dx && v.dy === dy && v.dz === dz)?.block ?? 'air'});
  }
  for (let y = 61; y <= 64; y++) for (let z = -4; z <= 4; z++) blocks.push({x: 10, y, z, block: 'glass'});
  return {snapshot: {blocks}, spec};
}
const grade = ({snapshot, spec}) => gradeGlassWall(snapshot, spec);

test('exact sculpture passes with explicit complete world observations', () => {
  assert.deepEqual(grade(fixture()), {passed: true, voxelIoU: 1, exactIoU: 1,
    matchedVoxels: 4, unionVoxels: 4, rotationDegrees: 0,
    targetVoxelCount: 4, actualVoxelCount: 4, glassCount: 36, glassIntact: true});
});
for (const turns of [1, 2, 3]) test(`${turns * 90}-degree horizontal rotation has IoU 1`, () => {
  const rotated = sculpture.map(v => {
    let {dx, dz} = v;
    for (let i = 0; i < turns; i++) [dx, dz] = [2 - dz, dx];
    return {...v, dx, dz};
  });
  const result = grade(fixture(sculpture, rotated));
  assert.equal(result.voxelIoU, 1);
  assert.equal(result.passed, true);
  assert.equal(result.rotationDegrees, turns * 90);
  assert.ok(result.exactIoU < 1);
});
test('missing or replaced glass fails even with perfect sculpture', () => {
  for (const block of ['air', 'glass_pane', 'white_stained_glass', 'stone']) {
    const f = fixture(); f.snapshot.blocks[27].block = block;
    const r = grade(f);
    assert.equal(r.voxelIoU, 1); assert.equal(r.glassCount, 35);
    assert.equal(r.glassIntact, false); assert.equal(r.passed, false);
  }
});
test('threshold boundary is inclusive, with no rounded promotion', () => {
  assert.equal(GLASS_WALL_THRESHOLD, 0.75);
  const target = [voxel(0, 0, 0), voxel(1, 0, 0), voxel(0, 1, 0), voxel(0, 2, 0)];
  for (const [count, iou, passed] of [[2, 0.5, false], [3, 0.75, true], [4, 1, true]]) {
    const r = grade(fixture(target, target.slice(0, count)));
    assert.equal(r.voxelIoU, iou); assert.equal(r.passed, passed);
  }
  const all = [];
  for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) all.push(voxel(x, y, z));
  const r = grade(fixture(all, all.slice(0, 20)));
  assert.equal(r.voxelIoU, 20 / 27); assert.equal(r.passed, false);
});
test('extras penalize union, wrong materials do not match, height is not rotated', () => {
  const target = [voxel(0, 0, 0)];
  assert.equal(grade(fixture(target, [...target, voxel(1, 1, 1)])).voxelIoU, 0.5);
  assert.equal(grade(fixture(target, [voxel(0, 0, 0, 'dirt')])).voxelIoU, 0);
  assert.equal(grade(fixture(target, [voxel(0, 1, 0)])).voxelIoU, 0);
});
test('empty build fails; empty/air-only target is invalid', () => {
  const r = grade(fixture(sculpture, []));
  assert.equal(r.voxelIoU, 0); assert.equal(r.passed, false);
  assert.throws(() => grade(fixture([])), /targetBlueprint/);
  for (const id of ['air', 'minecraft:air', 'cave_air', 'void_air']) {
    assert.throws(() => grade(fixture([voxel(0, 0, 0, id)])), /air/);
  }
});
test('namespaced IDs and explicit air variants normalize; input is not mutated', () => {
  const f = fixture();
  f.snapshot.blocks.forEach(c => { c.block = c.block === 'air' ? 'minecraft:cave_air' : `minecraft:${c.block}`; });
  const before = structuredClone(f);
  assert.equal(grade(f).passed, true); assert.deepEqual(f, before);
});
test('omitted occupied, empty-pad and wall observations never default to air', () => {
  for (const index of [0, 26, 27]) {
    const f = fixture(); f.snapshot.blocks.splice(index, 1);
    assert.throws(() => grade(f), /unobserved/);
  }
  const f = fixture(); f.snapshot.blocks = [];
  assert.throws(() => grade(f), /unobserved/);
});
test('duplicate observations, including identical and off-pad cells, are rejected', () => {
  for (const index of [0, 26, 27]) {
    for (const block of ['air', fixture().snapshot.blocks[index].block]) {
      const f = fixture(); f.snapshot.blocks.push({...f.snapshot.blocks[index], block});
      assert.throws(() => grade(f), /duplicate/);
    }
  }
  const f = fixture(); f.snapshot.blocks.push({x: 0, y: 0, z: 0, block: 'air'}, {x: 0, y: 0, z: 0, block: 'air'});
  assert.throws(() => grade(f), /duplicate/);
  assert.throws(() => grade(fixture([...sculpture, sculpture[0]])), /duplicate/);
});
test('malformed coordinates, blocks and claim-shaped inputs cannot succeed', () => {
  for (const bad of [NaN, Infinity, 0.1, '0', null, 30000001]) {
    const f = fixture(); f.snapshot.blocks[0].x = bad;
    assert.throws(() => grade(f), /coordinate/);
  }
  for (const bad of [null, '', {}, true, 'STONE', 'glass[waterlogged=false]', 'unknown:block']) {
    const f = fixture(); f.snapshot.blocks[0].block = bad;
    assert.throws(() => grade(f), /block/);
  }
  for (const bad of [null, {}, [], {passed: true, voxelIoU: 1}, {blocks: [], passed: true}]) {
    assert.throws(() => gradeGlassWall(bad, fixture().spec), /snapshot/);
  }
  for (const bad of [null, {}, [], {origin: [0, 0, 0]}]) {
    assert.throws(() => gradeGlassWall(fixture().snapshot, bad), /spec/);
  }
});
test('bounded blueprint, snapshot, origins and disjoint geometry', () => {
  for (const v of [voxel(-1, 0, 0), voxel(0, 3, 0), voxel(0, 0, 0.5)]) {
    assert.throws(() => grade(fixture([v])), /0..2/);
  }
  assert.throws(() => grade(fixture(Array(28).fill(sculpture[0]))), /1..27/);
  const f = fixture(); f.snapshot.blocks = Array(4097).fill(f.snapshot.blocks[0]);
  assert.throws(() => grade(f), /at most/);
  const overlap = fixture(); overlap.spec.buildPadOrigin = [10, 61, 0];
  assert.throws(() => grade(overlap), /overlaps/);
  const malformed = fixture(); malformed.spec.origin = [1, 2];
  assert.throws(() => grade(malformed), /origin/);
});
test('outside-pad cells do not improve the score or replace required wall cells', () => {
  const f = fixture(sculpture, []);
  f.snapshot.blocks.push({x: 999, y: 60, z: 0, block: 'stone'}, {x: 998, y: 60, z: 0, block: 'glass'});
  assert.equal(grade(f).passed, false);
  f.snapshot.blocks.splice(27, 1);
  assert.throws(() => grade(f), /unobserved/);
});
