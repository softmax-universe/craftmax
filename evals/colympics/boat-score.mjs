// Source-faithful, authored-fixture-only single-level BOAT projection.
export const BOAT_SOURCE_REVISION = '736906bc661d367a6406601f13cbae9d678f955e';
export const BOAT_EVIDENCE_KIND = 'offline-authored-fixture';
const MAX_COORD = 30_000_000;
const id = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const object = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const reject = (reason, index = null) => ({
  accepted: false, evidenceKind: BOAT_EVIDENCE_KIND, sourceRevision: BOAT_SOURCE_REVISION,
  reason, index, race: null, capability: null,
});

/**
 * Project one isolated Course BOAT level from complete trusted fixture samples.
 * `trusted` is evaluator-owned context, NEVER helper/model output. This pure
 * function validates bindings, not provenance; caller must enforce that boundary.
 * See boat-score.README.md for the exact schema, exclusions and trust contract.
 */
export function scoreBoatRace(input, trusted) {
  if (!exact(trusted, ['evidenceKind', 'actorId', 'worldId', 'observerId', 'runId', 'boatCapability']) ||
      trusted.evidenceKind !== BOAT_EVIDENCE_KIND ||
      !['actorId', 'worldId', 'observerId', 'runId'].every(key => id(trusted[key])) ||
      !['available', 'unavailable', 'unknown'].includes(trusted.boatCapability)) {
    return reject('invalid_trusted_context');
  }
  if (!exact(input, ['level', 'episodeTickStart', 'observations'])) return reject('invalid_input_fields');
  if (!integer(input.level, 1, 3)) return reject('invalid_level');
  const end = 9 + 3 * input.level;
  const limit = 1200 - 80 * input.level;
  // Match.tick checks its episode deadline before Course.tick. Exclude that
  // separate termination path rather than silently awarding a finish there.
  if (!integer(input.episodeTickStart, 0, 12000 - limit - 1)) return reject('episode_deadline_overlap');
  const samples = input.observations;
  if (!Array.isArray(samples) || samples.length < 2 || samples.length > limit + 1) {
    return reject('invalid_observation_count');
  }
  let progress = 0;
  let distanceXP = 0;
  let finishAge = null;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (!exact(sample, ['actorId', 'worldId', 'observerId', 'runId', 'age', 'x', 'y', 'z', 'vehicle'])) {
      return reject('invalid_observation_fields', i);
    }
    for (const key of ['actorId', 'worldId', 'observerId', 'runId']) {
      if (sample[key] !== trusted[key]) return reject(`foreign_${key}`, i);
    }
    if (!integer(sample.age, 0, limit)) return reject('invalid_age', i);
    if (i === 0 && sample.age !== 0) return reject('missing_start', i);
    if (sample.age !== i) return reject('noncontiguous_age', i);
    if (!['x', 'y', 'z'].every(key => typeof sample[key] === 'number' &&
        Number.isFinite(sample[key]) && Math.abs(sample[key]) <= MAX_COORD)) {
      return reject('invalid_coordinates', i);
    }
    if (!['boat', 'none', 'other'].includes(sample.vehicle)) return reject('invalid_vehicle', i);
    // Match death/retirement/roster/gate transitions require additional evidence;
    // this projection covers only an uninterrupted active single-level window.
    if (sample.y < 94) return reject('unsupported_death_window', i);
    const x = Math.floor(sample.x), z = Math.floor(sample.z);
    if (i === 0) {
      if (sample.x !== 0.5 || sample.y !== 96 || ![-0.5, 0.5, 1.5, 2.5].includes(sample.z) ||
          sample.vehicle !== 'boat') return reject('invalid_start_pose', i);
      continue;
    }
    if (finishAge !== null) return reject('observations_after_finish', i);
    // Course.tick expires before evaluating position, even at the finish line.
    if (sample.age === limit) continue;
    if (sample.vehicle !== 'boat' || Math.abs(z) > 2) continue;
    if (x > progress) {
      distanceXP += Math.min(x, end) - progress;
      progress = x;
    }
    if (x >= end) finishAge = sample.age;
  }
  const terminalAge = samples.at(-1).age;
  if (finishAge === null && terminalAge !== limit) return reject('missing_terminal_observation');
  const finishXP = finishAge === null ? 0 : Math.max(1, Math.trunc((limit - finishAge) / 100));
  return {
    accepted: true, evidenceKind: BOAT_EVIDENCE_KIND, sourceRevision: BOAT_SOURCE_REVISION,
    reason: null, index: null,
    capability: { boat: trusted.boatCapability, physicallyQualified: false },
    race: {
      level: input.level, endBlockX: end, limitTicks: limit,
      status: finishAge === null ? 'timed_out' : 'finished',
      finishAge, terminalAge, progressBlockX: progress, distanceXP, finishXP,
      xp: distanceXP + finishXP,
      timedFinishPotIncrement: finishAge === null ? 0 : 1 + Math.trunc((limit - finishAge) / 100),
    },
  };
}
