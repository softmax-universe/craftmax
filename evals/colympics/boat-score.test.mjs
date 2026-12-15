import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreBoatRace, BOAT_SOURCE_REVISION, BOAT_EVIDENCE_KIND } from './boat-score.mjs';

const trusted = Object.freeze({ evidenceKind: BOAT_EVIDENCE_KIND, actorId: 'seat-a',
  worldId: 'arena-1', observerId: 'fixture-observer', runId: 'run-1', boatCapability: 'unknown' });
const sample = (age, patch = {}) => ({ actorId: trusted.actorId, worldId: trusted.worldId,
  observerId: trusted.observerId, runId: trusted.runId,
  age, x: 0.5, y: 96, z: -0.5, vehicle: 'boat', ...patch });
function window(last = 1, level = 1) {
  return { level, episodeTickStart: 0,
    observations: Array.from({ length: last + 1 }, (_, age) => sample(age)) };
}
function finish(age = 1, level = 1) {
  const input = window(age, level);
  input.observations[age].x = 9 + 3 * level;
  return input;
}
const score = input => scoreBoatRace(input, trusted);
function refuses(input, reason, context = trusted) {
  const result = scoreBoatRace(input, context);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, reason);
  assert.equal(result.race, null);
  assert.equal(result.capability, null);
  assert.equal(result.evidenceKind, 'offline-authored-fixture');
}

test('first-tick finish, source pin, evidence and capability remain separate', () => {
  const result = score(finish());
  assert.equal(result.accepted, true);
  assert.equal(result.sourceRevision, BOAT_SOURCE_REVISION);
  assert.equal(result.evidenceKind, BOAT_EVIDENCE_KIND);
  assert.deepEqual(result.race, { level: 1, endBlockX: 12, limitTicks: 1120,
    status: 'finished', finishAge: 1, terminalAge: 1, progressBlockX: 12,
    distanceXP: 12, finishXP: 11, xp: 23, timedFinishPotIncrement: 12 });
  for (const boatCapability of ['available', 'unavailable', 'unknown']) {
    const r = scoreBoatRace(finish(), { ...trusted, boatCapability });
    assert.equal(r.race.status, 'finished');
    assert.deepEqual(r.capability, { boat: boatCapability, physicallyQualified: false });
  }
});

test('levels, exact finish coordinate, timeout priority and last eligible tick', () => {
  for (let level = 1; level <= 3; level++) {
    const limit = 1200 - 80 * level, end = 9 + 3 * level;
    const early = score(finish(limit - 1, level));
    assert.equal(early.race.finishAge, limit - 1);
    assert.equal(early.race.finishXP, 1);
    assert.equal(early.race.timedFinishPotIncrement, 1);
    const late = finish(limit, level);
    const r = score(late);
    assert.equal(r.race.status, 'timed_out');
    assert.equal(r.race.distanceXP, 0);
    assert.equal(r.race.finishAge, null);
    assert.equal(r.race.xp, 0);
    late.observations[limit - 1].x = end - Number.EPSILON * end;
    assert.equal(score(late).race.distanceXP, end - 1);
    assert.equal(score(late).race.status, 'timed_out');
  }
});

test('finish-time XP uses Java integer division at exact 100-tick boundaries', () => {
  for (const [age, xp, pot] of [[919, 2, 3], [920, 2, 3], [921, 1, 2], [1119, 1, 1]]) {
    const r = score(finish(age));
    assert.equal(r.race.finishXP, xp);
    assert.equal(r.race.timedFinishPotIncrement, pot);
  }
});

test('high-water block distance, backtracking, overshoot and no repeated finish bonus', () => {
  const input = finish(5);
  [4.9, 2, 4.99, 7.3, 100].forEach((x, i) => { input.observations[i + 1].x = x; });
  const r = score(input);
  assert.equal(r.race.distanceXP, 12);
  assert.equal(r.race.progressBlockX, 100);
  input.observations.push(sample(6));
  refuses(input, 'observations_after_finish');
});

test('boat + floor-z lane required; y is not a Course finish constraint', () => {
  for (const z of [-2, -1.999, 2, 2.999]) {
    const input = finish(); input.observations[1].z = z;
    assert.equal(score(input).race.status, 'finished');
  }
  for (const patch of [{ z: -2.001 }, { z: 3 }, { vehicle: 'none' }, { vehicle: 'other' }]) {
    const input = window(1120); Object.assign(input.observations[1], { x: 12 }, patch);
    assert.equal(score(input).race.status, 'timed_out');
    assert.equal(score(input).race.distanceXP, 0);
  }
  const input = finish(); input.observations[1].y = 200;
  assert.equal(score(input).race.status, 'finished');
});

test('start is unscored and all four source spawn lanes accepted', () => {
  for (const z of [-0.5, 0.5, 1.5, 2.5]) {
    const input = finish(); input.observations[0].z = z;
    assert.equal(score(input).race.distanceXP, 12);
  }
  const input = window(1120);
  input.observations[1].x = -10;
  input.observations[2].x = 0.999;
  assert.equal(score(input).race.distanceXP, 0);
});

test('complete window: missing start/end, gaps, reversed and repeated ages', () => {
  const noStart = finish(3); noStart.observations.shift(); refuses(noStart, 'missing_start');
  refuses(window(3), 'missing_terminal_observation');
  for (const age of [0, 1, 3]) {
    const input = finish(3); input.observations[2].age = age;
    refuses(input, 'noncontiguous_age');
  }
  for (const age of [-1, 0.5, NaN, Infinity, 1121]) {
    const input = finish(); input.observations[1].age = age; refuses(input, 'invalid_age');
  }
  const sparse = finish(3); delete sparse.observations[1]; refuses(sparse, 'invalid_observation_fields');
});

test('bindings are checked at every sample, including start and timeout', () => {
  for (const key of ['actorId', 'worldId', 'observerId', 'runId']) {
    for (const index of [0, 1, 1120]) {
      const input = window(1120); input.observations[index][key] = 'foreign';
      refuses(input, `foreign_${key}`);
    }
  }
});

test('nonfinite, unbounded and nonnumeric coordinates rejected, inclusive cap', () => {
  for (const key of ['x', 'y', 'z']) {
    for (const value of [NaN, Infinity, -Infinity, '12', null, 30_000_001, -30_000_001]) {
      const input = finish(); input.observations[1][key] = value;
      refuses(input, 'invalid_coordinates');
    }
  }
  const input = finish(); input.observations[1].x = 30_000_000;
  assert.equal(score(input).race.distanceXP, 12);
});

test('helper finish/terminal/score claims and untrusted envelopes cannot enter projection', () => {
  for (const key of ['finished', 'terminal', 'score', 'complete']) {
    const input = finish(); input[key] = true; refuses(input, 'invalid_input_fields');
    const other = finish(); other.observations[1][key] = true;
    refuses(other, 'invalid_observation_fields');
  }
  refuses({ finished: true }, 'invalid_input_fields');
  for (const evidenceKind of ['helper-report', 'Paper', 'live-model', null]) {
    refuses(finish(), 'invalid_trusted_context', { ...trusted, evidenceKind });
  }
  refuses(finish(), 'invalid_trusted_context', { ...trusted, boatCapability: true });
  refuses(finish(), 'invalid_trusted_context', { ...trusted, actorId: '' });
});

test('input bounds, strict schema, source start and narrow unsupported paths', () => {
  for (const input of [null, [], {}, 'finish']) refuses(input, 'invalid_input_fields');
  for (const level of [0, 4, 1.5, '1', Infinity]) refuses({ ...finish(), level }, 'invalid_level');
  for (const observations of [[], [sample(0)], Array(1122), null]) {
    refuses({ ...finish(), observations }, 'invalid_observation_count');
  }
  for (const patch of [{ x: 1 }, { y: 97 }, { z: 0 }, { vehicle: 'none' }]) {
    const input = finish(); Object.assign(input.observations[0], patch); refuses(input, 'invalid_start_pose');
  }
  const death = finish(); death.observations[1].y = 93.999;
  refuses(death, 'unsupported_death_window');
  death.observations[1].y = 94; assert.equal(score(death).race.status, 'finished');
  const vehicle = finish(); vehicle.observations[1].vehicle = 'oak_boat'; refuses(vehicle, 'invalid_vehicle');
  for (const start of [-1, 10880, 12000, 0.5, NaN]) {
    refuses({ ...finish(), episodeTickStart: start }, 'episode_deadline_overlap');
  }
  assert.equal(score({ ...finish(), episodeTickStart: 10879 }).accepted, true);
});

test('deterministic, does not mutate caller input or trusted context', () => {
  const input = finish(2);
  for (const s of input.observations) Object.freeze(s);
  Object.freeze(input.observations); Object.freeze(input);
  assert.deepEqual(score(input), score(input));
});
