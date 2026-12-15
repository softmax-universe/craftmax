import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeRedstoneBlackbox } from '../arenas/redstone-blackbox.mjs';

function fixture() {
  const levers = [0, 1, 2].map(x => ({ x, y: 70, z: 0 }));
  const lamp = { x: 3, y: 70, z: 0 };
  // Enumerate a complete sealed 3x3x3 shell, not only a convenient sample.
  const box = [];
  for (let x = 0; x < 3; x++) for (let y = 70; y < 73; y++) for (let z = 2; z < 5; z++) {
    if (x === 0 || x === 2 || y === 70 || y === 72 || z === 2 || z === 4) box.push({ x, y, z });
  }
  const config = { actorId: 'pip', worldId: 'arena-1', initialRevision: 10, finalRevision: 20,
    levers, lamp, box, hiddenRule: [true, false, true] };
  const initial = { actorId: 'pip', worldId: 'arena-1', revision: 10, blocks: [
    ...levers.map(p => ({ ...p, name: 'minecraft:lever', properties: { face: 'floor', facing: 'north', powered: 'false' } })),
    { ...lamp, name: 'minecraft:redstone_lamp', properties: { lit: 'false' } },
    ...box.map(p => ({ ...p, name: 'minecraft:stone', properties: {} })),
  ] };
  const final = structuredClone(initial);
  final.revision = 20;
  final.blocks[0].properties.powered = 'true';
  final.blocks[2].properties.powered = 'true';
  final.blocks[3].properties.lit = 'true';
  return { config, initial, final };
}
const score = f => gradeRedstoneBlackbox(f);

test('complete trusted world scores 1; deterministic, pure, and labelled offline', () => {
  const f = fixture(), saved = structuredClone(f);
  const result = score(f);
  assert.deepEqual(result, { status: 'complete', passed: true, reward: 1,
    subRewards: { levers: 1, lamp: 1, box: 1 }, reasons: [], evidence: 'offline-snapshot' });
  assert.deepEqual(score(f), result);
  assert.deepEqual(f, saved);
  assert.equal(JSON.stringify(result).includes('hiddenRule'), false);
});

test('idle world is not completion', () => {
  const f = fixture();
  f.final = structuredClone(f.initial); f.final.revision = 20;
  assert.deepEqual(score(f).subRewards, { levers: 0, lamp: 0, box: 1 });
  assert.equal(score(f).reward, 0);
});

test('lit lamp does not hide wrong levers, even with a helper success report', () => {
  const f = fixture(); f.final.blocks[1].properties.powered = 'true';
  f.helperReport = { passed: true, hiddenRule: [true, true, true] };
  assert.equal(score(f).passed, false);
  assert.deepEqual(score(f).reasons, ['levers']);
});

test('hidden rule comes only from grader configuration', () => {
  const f = fixture(); f.config.hiddenRule = [false, true, false];
  assert.equal(score(f).subRewards.levers, 0);
});

test('correct levers with an unlit lamp fail', () => {
  const f = fixture(); f.final.blocks[3].properties.lit = 'false';
  assert.deepEqual(score(f).reasons, ['lamp']);
});

for (const [label, mutate] of [
  ['removed shell cell', b => { b.name = 'minecraft:air'; }],
  ['substituted shell cell', b => { b.name = 'minecraft:dirt'; }],
  ['changed block state', b => { b.properties = { axis: 'x' }; }],
]) test(`box integrity rejects ${label}`, () => {
  const f = fixture(); mutate(f.final.blocks.at(-1));
  assert.deepEqual(score(f).reasons, ['box']); assert.equal(score(f).reward, 0);
});

test('order of reads and state properties does not affect completion', () => {
  const f = fixture();
  f.final.blocks.reverse();
  for (const b of f.final.blocks) b.properties = Object.fromEntries(Object.entries(b.properties).reverse());
  assert.equal(score(f).passed, true);
});

for (const phase of ['initial', 'final']) {
  for (const [label, mutate] of [
    ['missing cells', s => s.blocks.pop()],
    ['missing block array', s => { delete s.blocks; }],
    ['null read', s => { s.blocks[4] = null; }],
    ['duplicate cells', s => { s.blocks[4] = structuredClone(s.blocks[5]); }],
    ['extra cells', s => { s.blocks.push({ x: 20, y: 70, z: 0, name: 'minecraft:air', properties: {} }); }],
    ['wrong world', s => { s.worldId = 'other-world'; }],
    ['wrong actor', s => { s.actorId = 'dot'; }],
    ['missing actor', s => { delete s.actorId; }],
    ['stale revision', s => { s.revision--; }],
    ['missing revision', s => { delete s.revision; }],
    ['helper projection', s => { s.report = 'complete'; }],
    ['invalid state', s => { s.blocks[0].properties.powered = true; }],
    ['missing lever state', s => { delete s.blocks[0].properties.powered; }],
    ['missing lamp state', s => { delete s.blocks[3].properties.lit; }],
    ['invalid coordinate', s => { s.blocks[0].x = 0.5; }],
    ['outside height', s => { s.blocks[0].y = 320; }],
    ['unsafe coordinate', s => { s.blocks[0].z = Number.MAX_SAFE_INTEGER; }],
  ]) test(`${phase}: ${label} is unknown, never implicit air or completion`, () => {
    const f = fixture(); mutate(f[phase]);
    const r = score(f);
    assert.equal(r.status, 'unknown'); assert.equal(r.passed, false); assert.equal(r.reward, 0);
    assert.deepEqual(r.subRewards, { levers: null, lamp: null, box: null });
  });
}

for (const [label, mutate] of [
  ['missing rule', c => { delete c.hiddenRule; }],
  ['sparse rule', c => { delete c.hiddenRule[0]; }],
  ['sparse lever cells', c => { delete c.levers[0]; }],
  ['sparse box cells', c => { delete c.box[0]; }],
  ['nonboolean rule', c => { c.hiddenRule[0] = 1; }],
  ['wrong lever count', c => { c.levers.pop(); }],
  ['empty box', c => { c.box = []; }],
  ['duplicate cell', c => { c.box.push(c.box[0]); }],
  ['overlapping lamp', c => { c.lamp = c.levers[0]; }],
  ['bad position', c => { c.levers[0].x = NaN; }],
  ['world border', c => { c.lamp.x = 30_000_000; }],
  ['negative revision', c => { c.initialRevision = -1; }],
  ['nonmonotonic revision', c => { c.finalRevision = c.initialRevision; }],
]) test(`trusted configuration rejects ${label}`, () => {
  const f = fixture(); mutate(f.config); assert.throws(() => score(f), TypeError);
});

test('swapping both snapshots to another world cannot override trusted provenance', () => {
  const f = fixture(); f.initial.worldId = f.final.worldId = 'arena-2';
  assert.equal(score(f).status, 'unknown');
});

test('bad initial arena cannot establish an intact box or valid puzzle', () => {
  for (const index of [0, 3, 4]) {
    const f = fixture(); f.initial.blocks[index].name = 'minecraft:air';
    assert.equal(score(f).status, 'unknown');
  }
});

test('non-lever and non-lamp blocks cannot spoof typed state properties', () => {
  for (const index of [0, 3]) {
    const f = fixture(); f.final.blocks[index].name = 'minecraft:stone';
    assert.equal(score(f).passed, false);
  }
});
