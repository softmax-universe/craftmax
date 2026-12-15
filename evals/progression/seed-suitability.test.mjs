import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gradeSeedSuitability as grade, LIMITS } from './seed-suitability.mjs';

const revision = 'a'.repeat(40);
const dimension = 'minecraft:overworld';
function fixture() {
  const cells = [];
  for (let x = -2; x <= 2; x++) for (let y = 62; y <= 66; y++) for (let z = -2; z <= 2; z++) {
    cells.push({ position: { x, y, z }, dimension, resource: 'other', reachable: true });
  }
  const input = { version: 1, policy: { sourceRevision: revision, surveySource: 'trusted-fixture-v1', dimension,
    radii: { tree: 2, stone: 2, iron: 2, diamond: 2 }, splits: { practice: ['1'], heldOut: ['2'] } },
  surveys: [{ seed: '1', sourceRevision: revision, surveySource: 'trusted-fixture-v1', surveyId: 'fixture-1',
    dimension, spawn: { x: 0, y: 64, z: 0 }, coverage: { min: { x: -2, y: 62, z: -2 },
      max: { x: 2, y: 66, z: 2 }, complete: true }, cells }] };
  for (const [resource, pos] of Object.entries({ tree: [-1, 64, 0], stone: [0, 64, 0], iron: [1, 64, 0], diamond: [0, 63, 0] })) {
    at(input, ...pos).resource = resource;
  }
  return input;
}
function at(f, x, y, z) { return f.surveys[0].cells.find(c => c.position.x === x && c.position.y === y && c.position.z === z); }
const result = f => grade(f).results[0];
function move(f, resource, x, y, z) {
  f.surveys[0].cells.find(c => c.resource === resource).resource = 'other';
  at(f, x, y, z).resource = resource;
}

test('complete trusted availability accepts and pins provenance without played-seed claims', () => {
  const f = fixture(), before = structuredClone(f), r = result(f);
  assert.equal(r.status, 'accepted'); assert.equal(r.split, 'practice');
  assert.equal(r.sourceRevision, revision); assert.equal(r.surveyId, 'fixture-1');
  assert.equal(r.played, false); assert.equal(r.evidence, 'offline_trusted_survey_only');
  assert.deepEqual(r.coverage, f.surveys[0].coverage); assert.deepEqual(f, before);
  const output = grade(f); output.policy.splits.practice.push('3');
  assert.deepEqual(f, before);
});
test('complete no-tree survey rejects with absence reason', () => {
  const f = fixture(); f.surveys[0].cells.find(c => c.resource === 'tree').resource = 'other';
  assert.equal(result(f).status, 'rejected');
  assert.equal(result(f).checks.tree.reason, 'absent_within_radius');
});
test('incomplete flag or missing cell yields unknown, even with all witnesses', () => {
  for (const change of [f => { f.surveys[0].coverage.complete = false; }, f => { f.surveys[0].cells.pop(); }]) {
    const f = fixture(); change(f);
    assert.equal(result(f).status, 'unknown');
    assert.ok(Object.values(result(f).checks).every(c => c.reason === 'incomplete_coverage'));
  }
});
test('incomplete no-tree survey cannot prove absence', () => {
  const f = fixture(); f.surveys[0].cells = []; f.surveys[0].coverage.complete = false;
  assert.equal(result(f).status, 'unknown');
});
test('inclusive 3D Euclidean distance, not cube or horizontal distance', () => {
  for (const pos of [[2, 64, 0], [0, 66, 0], [0, 64, -2]]) {
    const f = fixture(); move(f, 'diamond', ...pos); assert.equal(result(f).checks.diamond.status, 'accepted');
  }
  for (const pos of [[2, 65, 0], [0, 66, 1], [2, 66, 2]]) {
    const f = fixture(); move(f, 'diamond', ...pos); assert.equal(result(f).checks.diamond.status, 'rejected');
  }
  const f = fixture(); f.policy.radii.stone = 0; assert.equal(result(f).checks.stone.status, 'accepted');
});
test('spawn-relative translation preserves grade', () => {
  const f = fixture(), s = f.surveys[0];
  for (const p of [s.spawn, s.coverage.min, s.coverage.max, ...s.cells.map(c => c.position)]) { p.x += 123; p.z -= 456; }
  assert.equal(result(f).status, 'accepted');
});
test('full enumerated box insufficient for radius stays unknown', () => {
  const f = fixture(); f.policy.radii.tree = 3;
  assert.equal(result(f).checks.tree.reason, 'insufficient_coverage');
  assert.equal(result(f).status, 'unknown');
});
test('reachability is explicitly trusted evidence, not inferred from resource presence', () => {
  const f = fixture(), c = f.surveys[0].cells.find(c => c.resource === 'stone');
  c.reachable = null; assert.equal(result(f).checks.stone.reason, 'reachability_unknown');
  c.reachable = false; assert.equal(result(f).checks.stone.reason, 'not_reachable');
  f.surveys[0].cells.find(c => c.resource === 'tree').reachable = null;
  assert.equal(result(f).checks.tree.status, 'accepted');
});
test('known rejection remains decisive when another criterion is unknown', () => {
  const f = fixture(); f.surveys[0].cells.find(c => c.resource === 'stone').reachable = null;
  f.surveys[0].cells.find(c => c.resource === 'tree').resource = 'other';
  assert.equal(result(f).status, 'rejected');
});
test('wrong source, revision, dimension or split pins are unknown, never rejection', () => {
  for (const edit of [s => { s.sourceRevision = 'b'.repeat(40); }, s => { s.surveySource = 'untrusted'; },
    s => { s.dimension = 'minecraft:the_nether'; s.cells.forEach(c => { c.dimension = s.dimension; }); },
    s => { s.seed = '3'; }]) {
    const f = fixture(); edit(f.surveys[0]); const r = result(f);
    assert.equal(r.status, 'unknown'); assert.equal(r.reasons.length, 1);
    assert.ok(Object.values(r.checks).every(c => c.reason === 'untrusted_pins'));
  }
});
test('held-out membership and full signed 64-bit seed strings are preserved', () => {
  for (const seed of ['2', '-9223372036854775808', '9223372036854775807']) {
    const f = fixture(); f.policy.splits.heldOut = [seed]; f.surveys[0].seed = seed;
    assert.equal(result(f).split, 'heldOut'); assert.equal(result(f).seed, seed);
  }
});
test('world-height clipped coverage works in every dimension', () => {
  for (const dimension of ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end']) {
    const f = fixture(), s = f.surveys[0], y = dimension === 'minecraft:overworld' ? -64 : 0;
    f.policy.dimension = s.dimension = dimension;
    s.spawn.y = y; s.coverage.min.y = y; s.coverage.max.y = y + 2;
    s.cells = s.cells.filter(c => c.position.y <= 64);
    s.cells.forEach(c => { c.position.y += y - 62; c.dimension = dimension; c.resource = 'other'; });
    for (const [i, resource] of ['tree', 'stone', 'iron', 'diamond'].entries()) at(f, i % 2, y + Math.floor(i / 2), 0).resource = resource;
    assert.equal(result(f).status, 'accepted');
  }
});
test('duplicate/conflicting cells, survey seeds/ids and split overlaps fail closed', () => {
  const edits = [
    f => { f.surveys[0].cells.push(structuredClone(f.surveys[0].cells[0])); },
    f => { const c = structuredClone(f.surveys[0].cells[0]); c.resource = 'diamond'; f.surveys[0].cells.push(c); },
    f => { f.surveys.push(structuredClone(f.surveys[0])); },
    f => { const s = structuredClone(f.surveys[0]); s.seed = '2'; f.surveys.push(s); },
    f => { f.policy.splits.heldOut.push('1'); }, f => { f.policy.splits.practice.push('1'); },
  ];
  for (const edit of edits) { const f = fixture(); edit(f); assert.throws(() => grade(f), TypeError); }
});
test('malformed and oversized inputs fail closed', () => {
  for (const bad of [null, [], {}, 'input', 1]) assert.throws(() => grade(bad), TypeError);
  const edits = [f => { f.version = 2; }, f => { f.extra = true; }, f => { f.surveys = null; },
    f => { f.policy.sourceRevision = 'main'; }, f => { f.surveys[0].seed = 1; },
    f => { f.surveys[0].seed = '01'; }, f => { f.surveys[0].seed = '9223372036854775808'; },
    f => { f.policy.radii.tree = Infinity; }, f => { f.policy.radii.tree = -1; },
    f => { f.policy.radii.tree = LIMITS.radius + 1; }, f => { f.surveys[0].spawn.x = 0.1; },
    f => { f.surveys[0].spawn.y = 320; }, f => { f.surveys[0].dimension = '__proto__'; },
    f => { f.surveys[0].cells[0].dimension = 'minecraft:the_end'; },
    f => { f.surveys[0].cells[0].resource = 'minecraft:diamond_ore'; },
    f => { f.surveys[0].cells[0].reachable = 'yes'; },
    f => { f.surveys[0].coverage.complete = 'true'; },
    f => { f.surveys[0].coverage.min.x = 3; }, f => { f.surveys[0].coverage.max.x = 10000; },
    f => { f.surveys[0].cells[0].position.x = -3; },
    f => { f.surveys = Array(LIMITS.surveys + 1).fill(f.surveys[0]); },
    f => { f.surveys[0].cells = Array(LIMITS.cells + 1).fill(f.surveys[0].cells[0]); },
  ];
  for (const edit of edits) { const f = fixture(); edit(f); assert.throws(() => grade(f), TypeError); }
});
test('coercible array dimensions fail schema validation in API and CLI', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seed-dimensions-'));
  const cli = fileURLToPath(new URL('./seed-suitability.mjs', import.meta.url));
  try {
    for (const target of ['policy', 'survey']) {
      const f = fixture();
      if (target === 'policy') f.policy.dimension = ['minecraft:overworld'];
      else {
        f.surveys[0].dimension = ['minecraft:overworld'];
        f.surveys[0].cells = []; f.surveys[0].coverage.complete = false;
      }
      assert.throws(() => grade(f), TypeError);
      const path = join(dir, `${target}.json`);
      await writeFile(path, JSON.stringify(f));
      const r = spawnSync(process.execPath, [cli, path], { encoding: 'utf8', timeout: 10000 });
      assert.equal(r.status, 2); assert.equal(r.stdout, '');
      assert.equal(r.stderr, 'seed-suitability: invalid input or unreadable regular file\n');
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('CLI integration: accepted, rejected, unknown are data; invalid input exits 2 without excerpts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seed-suitability-'));
  const cli = fileURLToPath(new URL('./seed-suitability.mjs', import.meta.url));
  const path = join(dir, 'survey.json');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10000 });
  try {
    for (const status of ['accepted', 'rejected', 'unknown']) {
      const f = fixture();
      if (status === 'rejected') f.surveys[0].cells.find(c => c.resource === 'tree').resource = 'other';
      if (status === 'unknown') f.surveys[0].coverage.complete = false;
      await writeFile(path, JSON.stringify(f)); const r = run(path);
      assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(r.stdout).results[0].status, status);
      assert.equal(r.stderr, '');
    }
    for (const body of ['SECRET invalid json', '{"version":1}', ' '.repeat(LIMITS.bytes + 1), Buffer.from([255])]) {
      await writeFile(path, body); const r = run(path);
      assert.equal(r.status, 2); assert.equal(r.stdout, ''); assert.doesNotMatch(r.stderr, /SECRET|version/);
    }
    for (const args of [[], [path, 'extra'], ['--live'], [join(dir, 'missing')], [dir]]) assert.equal(run(...args).status, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
