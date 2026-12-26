import test from 'node:test';
import assert from 'node:assert/strict';
import { surveyPortalFrame, MAX_SNAPSHOT_CELLS, MAX_SNAPSHOT_AGE_MS } from '../portal-frame-survey.mjs';
import { skills } from '../library.mjs';

function fixture(axis = 'x', width = 2, height = 3) {
  const context = { owner: 'owner-a', world: 'world-a', now: 10_000 };
  const candidate = { owner: context.owner, world: context.world, origin: { x: -3, y: 64, z: -7 }, axis, width, height };
  const blocks = [], at = (u, v) => ({ ...candidate.origin, [axis]: candidate.origin[axis] + u, y: candidate.origin.y + v });
  // Independent perimeter enumerator: four corners deliberately unobserved.
  for (let u = 0; u < width; u++) {
    blocks.push({ pos: at(u, -1), name: 'minecraft:obsidian' }, { pos: at(u, height), name: 'minecraft:obsidian' });
    for (let v = 0; v < height; v++) blocks.push({ pos: at(u, v), name: 'minecraft:air' });
  }
  for (let v = 0; v < height; v++) blocks.push({ pos: at(-1, v), name: 'minecraft:obsidian' }, { pos: at(width, v), name: 'minecraft:obsidian' });
  const snapshot = { owner: context.owner, world: context.world, observedAt: context.now, blocks };
  return { context, candidate, snapshot, at, run() { return surveyPortalFrame(candidate, snapshot, context); } };
}
for (const axis of ['x', 'z']) for (const [width, height] of [[2, 3], [5, 8], [21, 21]]) {
  test(`${axis} ${width}x${height} rectangle counts and exact cells`, () => {
    const f = fixture(axis, width, height), r = f.run();
    assert.equal(r.frameComplete, true);
    assert.equal(r.frame.verifiedObsidian.length, 2 * width + 2 * height);
    assert.equal(r.interior.air.length, width * height);
    assert.equal(r.corners.unknown.length, 4);
    const actual = [...r.frame.verifiedObsidian, ...r.interior.air, ...r.corners.unknown];
    assert.equal(new Set(actual.map(p => JSON.stringify(p))).size, (width + 2) * (height + 2));
    assert.ok(actual.every(p => p[axis === 'x' ? 'z' : 'x'] === f.candidate.origin[axis === 'x' ? 'z' : 'x']));
    assert.ok(r.frame.verifiedObsidian.some(p => p[axis] === f.candidate.origin[axis] - 1 && p.y === 64));
    assert.ok(r.frame.verifiedObsidian.some(p => p[axis] === f.candidate.origin[axis] + width && p.y === 64 + height - 1));
    assert.ok(r.frame.verifiedObsidian.some(p => p[axis] === f.candidate.origin[axis] && p.y === 63));
    assert.ok(r.frame.verifiedObsidian.some(p => p[axis] === f.candidate.origin[axis] + width - 1 && p.y === 64 + height));
  });
}
test('only observed non-corner obsidian completes a frame; no unknown-as-air', () => {
  const f = fixture();
  const removed = f.snapshot.blocks.shift();
  f.snapshot.blocks[0].name = 'minecraft:air';
  f.snapshot.blocks[1].name = 'minecraft:crying_obsidian';
  f.snapshot.blocks.find(b => b.name === 'minecraft:obsidian').name = 'minecraft:crying_obsidian';
  const r = f.run();
  assert.equal(r.frameComplete, false);
  assert.deepEqual(r.frame.unknown, [removed.pos]);
  assert.equal(r.frame.missing.length, 1);
  assert.equal(r.frame.wrongMaterial[0].name, 'minecraft:crying_obsidian');
  assert.equal(r.interior.occupied.length, 1);
  assert.equal(r.interior.occupied[0].name, 'minecraft:crying_obsidian');
});
for (const name of ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']) test(`${name} is known missing frame material and known interior air`, () => {
  const f = fixture(); f.snapshot.blocks[0].name = name;
  for (const b of f.snapshot.blocks) if (b.name === 'minecraft:air') b.name = name;
  const r = f.run(); assert.equal(r.frame.missing.length, 1); assert.equal(r.interior.air.length, 6);
});
test('corner observations are optional and never alter required frame result', () => {
  const f = fixture();
  for (const [pos, name] of [[f.at(-1, -1), 'minecraft:air'], [f.at(2, -1), 'minecraft:crying_obsidian'], [f.at(-1, 3), 'minecraft:obsidian']]) f.snapshot.blocks.push({ pos, name });
  const r = f.run(); assert.equal(r.frameComplete, true);
  assert.equal(r.corners.missing.length, 1); assert.equal(r.corners.wrongMaterial.length, 1);
  assert.equal(r.corners.verifiedObsidian.length, 1); assert.equal(r.corners.unknown.length, 1);
});
for (const name of ['minecraft:nether_portal', 'minecraft:fire', 'minecraft:water', 'minecraft:stone', 'mod:unknown']) test(`interior ${name} is occupancy, not activation/traversability`, () => {
  const f = fixture(); f.snapshot.blocks.find(b => b.name === 'minecraft:air').name = name;
  const r = f.run(); assert.equal(r.frameComplete, true); assert.equal(r.interior.occupied[0].name, name);
  assert.equal(r.interior.air.length, 5);
});
test('absent and explicitly unknown interior observations stay unknown', () => {
  const f = fixture(); f.snapshot.blocks = f.snapshot.blocks.filter(b => b.name !== 'minecraft:air');
  f.snapshot.blocks.push({ pos: f.at(0, 0), name: null });
  const r = f.run(); assert.equal(r.interior.unknown.length, 6); assert.deepEqual(r.interior.air, []);
});
test('identical duplicates tolerated, conflicting duplicates rejected including irrelevant cells', () => {
  const f = fixture(); f.snapshot.blocks.push(structuredClone(f.snapshot.blocks[0])); assert.equal(f.run().frameComplete, true);
  f.snapshot.blocks.push({ pos: { x: 50, y: 64, z: 50 }, name: 'minecraft:air' }, { pos: { x: 50, y: 64, z: 50 }, name: null });
  assert.throws(() => f.run(), /conflicting/);
});
for (const [label, mutate] of [
  ['foreign candidate owner', f => { f.candidate.owner = 'foreign'; }],
  ['foreign candidate world', f => { f.candidate.world = 'foreign'; }],
  ['foreign snapshot owner', f => { f.snapshot.owner = 'foreign'; }],
  ['foreign snapshot world', f => { f.snapshot.world = 'foreign'; }],
  ['missing world', f => { delete f.snapshot.world; }],
  ['blank owner', f => { f.context.owner = ''; }],
  ['old snapshot', f => { f.snapshot.observedAt = f.context.now - MAX_SNAPSHOT_AGE_MS - 1; }],
  ['future snapshot', f => { f.snapshot.observedAt++; }],
  ['missing clock', f => { delete f.context.now; }],
  ['NaN clock', f => { f.context.now = NaN; }],
  ['unsafe timestamp', f => { f.snapshot.observedAt = Number.MAX_SAFE_INTEGER + 1; }],
  ['negative timestamp', f => { f.snapshot.observedAt = -1; }],
  ['wrong axis', f => { f.candidate.axis = 'y'; }],
  ['ambiguous axis', f => { f.candidate.axis = ['x', 'z']; }],
  ['too narrow', f => { f.candidate.width = 1; }],
  ['too short', f => { f.candidate.height = 2; }],
  ['too wide', f => { f.candidate.width = 22; }],
  ['too high', f => { f.candidate.height = 22; }],
  ['fractional width', f => { f.candidate.width = 2.5; }],
  ['infinite height', f => { f.candidate.height = Infinity; }],
  ['unsafe origin', f => { f.candidate.origin.x = Number.MAX_SAFE_INTEGER + 1; }],
  ['fractional origin', f => { f.candidate.origin.z = 0.5; }],
  ['unsafe observation', f => { f.snapshot.blocks[0].pos.y = NaN; }],
  ['derived frame outside envelope', f => { f.candidate.origin.x = 30_000_000; }],
  ['derived top outside envelope', f => { f.candidate.origin.y = 2048; }],
  ['extra geometry', f => { f.candidate.max = { x: 2, y: 3, z: 4 }; }],
  ['multiple candidates', f => { f.candidate.frames = []; }],
  ['extra observation metadata', f => { f.snapshot.blocks[0].remembered = true; }],
  ['invalid material', f => { f.snapshot.blocks[0].name = ''; }],
  ['unqualified material', f => { f.snapshot.blocks[0].name = 'obsidian'; }],
  ['missing material', f => { delete f.snapshot.blocks[0].name; }],
  ['unbounded snapshot', f => { f.snapshot.blocks = Array(MAX_SNAPSHOT_CELLS + 1).fill(f.snapshot.blocks[0]); }],
]) test(`rejects ${label}`, () => {
  const f = fixture(); mutate(f); assert.throws(() => f.run(), /portal_frame_survey:/);
});
test('age boundary is inclusive and empty observations are an entirely unknown report', () => {
  const f = fixture(); f.snapshot.observedAt -= MAX_SNAPSHOT_AGE_MS; f.snapshot.blocks = [];
  const r = f.run(); assert.equal(r.frame.unknown.length, 10); assert.equal(r.corners.unknown.length, 4);
  assert.equal(r.interior.unknown.length, 6); assert.equal(r.frameComplete, false);
});
test('pure deterministic detached output, standalone without registration/actions/authority fields', () => {
  const f = fixture(), before = structuredClone([f.candidate, f.snapshot, f.context]);
  const r = f.run(); assert.deepEqual(r, f.run()); assert.deepEqual([f.candidate, f.snapshot, f.context], before);
  r.candidate.origin.x = 20; r.frame.verifiedObsidian[0].x = 30;
  assert.deepEqual([f.candidate, f.snapshot, f.context], before);
  assert.equal(skills['portal-frame-survey'], undefined);
  for (const k of ['act', 'path', 'permission', 'ownership', 'active', 'safe', 'canIgnite', 'canCross']) assert.equal(r[k], undefined);
});
