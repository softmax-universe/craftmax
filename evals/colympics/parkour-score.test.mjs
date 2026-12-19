import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreParkour, PARKOUR_VERSION as version, PARKOUR_LIMITS } from './parkour-score.mjs';
const binding = { actorId: 'pip', worldId: 'world-1', dimension: 'minecraft:overworld',
  connectionId: 'connection-1', runId: 'run-1', courseId: 'parkour-1', courseRevision: 'immutable-1' };
const fixture = () => ({ semantics: 'upstream-practice/no-restart/v1', ...binding, level: 1,
  startTick: 100, deadlineTick: 1220, start: { x: 0, y: 96, z: 0 },
  checkpoints: Array.from({ length: 4 }, (_, i) => ({ x: (i + 1) * 3, y: 96, z: (i + 1) % 2 })) });
function row(tick, position = { x: 0, y: 96, z: 0 }, onGround = true) {
  return { ...binding, source: 'trusted-parkour-observer/v1', evidenceId: `read-${tick}`, tick,
    position, onGround, alive: true, reset: false,
    motion: tick === 100 ? null : { fromEvidenceId: `read-${tick - 1}`, kind: 'locomotion', continuous: true } };
}
function winning() {
  const observations = [row(100)];
  for (const p of fixture().checkpoints) {
    observations.push(row(100 + observations.length, { ...p, x: p.x - 1, y: 97 }, false));
    observations.push(row(100 + observations.length, p));
  }
  return { version, fixture: fixture(), observations };
}
const score = v => scoreParkour(v);
test('ordered grounded checkpoints and final checkpoint finish; data is not mutated', () => {
  const v = winning(), before = structuredClone(v), r = score(v);
  assert.equal(r.status, 'pass'); assert.equal(r.checkpoints, 4); assert.equal(r.proof, 'offline');
  assert.deepEqual(r.witness, { tick: 108, evidenceId: 'read-108' });
  assert.deepEqual(v, before);
});
test('skip, reverse and duplicate checkpoint re-entry do not count', () => {
  for (const index of [1, 2, 3]) {
    const v = winning(); v.observations[2].position = v.fixture.checkpoints[index];
    assert.equal(score(v).status, 'failure');
  }
  for (const p of [fixture().checkpoints[0], fixture().checkpoints[2]]) {
    const v = winning(); v.observations[4].position = p;
    assert.equal(score(v).status, 'failure');
  }
});
test('dwelling at checkpoint is not an extra checkpoint; endpoint alone is insufficient', () => {
  const v = winning(); v.observations[3].position = v.fixture.checkpoints[0]; v.observations[3].onGround = true;
  assert.notEqual(score(v).status, 'pass');
  const endpoint = winning(); endpoint.observations = [row(100), row(101, endpoint.fixture.checkpoints.at(-1))];
  assert.equal(score(endpoint).status, 'failure');
});
test('same actor/world/connection/run/course evidence required, including suffix after finish', () => {
  for (const k of Object.keys(binding)) {
    const v = winning(); v.observations.at(-1)[k] = 'foreign'; assert.throws(() => score(v), TypeError);
    const suffix = winning(); suffix.observations.push({ ...row(109), [k]: 'foreign' });
    assert.throws(() => score(suffix), TypeError);
  }
  const v = winning(); v.observations[1].source = 'model'; assert.throws(() => score(v), TypeError);
});
test('teleport, discontinuity, death and reset invalidate an attempt', () => {
  for (const kind of ['teleport', 'discontinuity']) {
    const v = winning(); v.observations[1].motion.kind = kind;
    assert.equal(score(v).status, 'failure');
  }
  for (const [field, value] of [['alive', false], ['reset', true]]) {
    const v = winning(); v.observations[3][field] = value; assert.equal(score(v).status, 'failure');
  }
  const v = winning(); v.observations[1].motion.continuous = false;
  assert.equal(score(v).status, 'failure');
});
test('missing locomotion, airborne landing, state channels, initial row or intermediate tick are unknown', () => {
  for (const key of ['position', 'alive', 'onGround', 'reset', 'motion']) {
    const v = winning(); v.observations[1][key] = null; assert.equal(score(v).status, 'unknown');
  }
  const v = winning(); v.observations[1].onGround = true; assert.equal(score(v).status, 'unknown');
  const empty = winning(); empty.observations = []; assert.equal(score(empty).status, 'unknown');
  const gap = winning(); gap.observations.splice(3, 1);
  gap.observations[3].motion.fromEvidenceId = gap.observations[2].evidenceId;
  assert.equal(score(gap).status, 'unknown');
});
test('deadline is exclusive upstream: full continuous idle capture times out; late finish cannot pass', () => {
  const v = winning(); v.observations = Array.from({ length: 1121 }, (_, i) => row(100 + i));
  assert.equal(score(v).status, 'failure'); assert.equal(score(v).reason, 'timeout');
  const late = winning();
  late.observations = [...Array.from({ length: 1114 }, (_, i) => row(100 + i)), ...late.observations.slice(1).map((o, i) => ({
    ...o, tick: 1214 + i, evidenceId: `read-${1214 + i}`,
    motion: { ...o.motion, fromEvidenceId: `read-${1213 + i}` } }))];
  assert.equal(score(late).status, 'failure');
});
test('unsupported course semantics/geometry/clock never invent parity', () => {
  for (const mutate of [f => { f.semantics = 'curated-map'; }, f => { f.checkpoints[0].x++; },
    f => { f.deadlineTick--; }, f => { f.start.x++; }, f => { f.checkpoints.pop(); }]) {
    const v = winning(); mutate(v.fixture); assert.equal(score(v).status, 'unsupported');
  }
});
test('duplicate/conflicting/nonfinite/out-of-order evidence and malformed structure reject', () => {
  for (const mutate of [v => { v.observations[2].tick = 100; },
    v => { v.observations[2].evidenceId = 'read-100'; },
    v => { v.observations[2].motion.fromEvidenceId = 'foreign'; },
    v => { v.fixture.checkpoints[1] = v.fixture.checkpoints[0]; },
    v => { v.observations[1].modelClaim = 'won'; },
    v => { v.observations = new Array(2); },
    v => { v.observations = new Array(PARKOUR_LIMITS.observations + 1); }]) {
    const v = winning(); mutate(v); assert.throws(() => score(v), TypeError);
  }
  for (const bad of [NaN, Infinity, '3', 1.5, 30000001]) {
    const v = winning(); v.observations[1].position.x = bad; assert.throws(() => score(v), TypeError);
  }
  for (const bad of [null, [], 1, new Date()]) assert.throws(() => score(bad), TypeError);
  const getter = winning(); Object.defineProperty(getter.observations[1], 'position', { get() { throw Error('executed'); } });
  assert.throws(() => score(getter), TypeError);
});
