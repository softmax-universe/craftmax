// Offline single-seat, single-wave evidence reducer; no transport or reward authority.
export const NIGHTWATCH_SOURCE = '736906bc661d367a6406601f13cbae9d678f955e';
export const NIGHTWATCH_LIMITS = Object.freeze({ bytes: 2_000_000, samples: 1202 });
const bindingKeys = ['episode', 'world', 'actor', 'policyRevision', 'observer'];
const resultBase = Object.freeze({
  evidence: 'offline-authored-fixture', sourceRevision: NIGHTWATCH_SOURCE,
  scope: 'single-seat-single-wave', liveCombatCapability: 'unmeasured',
  paper: false, liveModel: false, launchClearance: false, wholeIdeaComplete: false,
});
function reject(reason) { return { ...resultBase, accepted: false, reason, score: null }; }
function check(ok, reason) { if (!ok) throw new Error(reason); }
function object(value, keys, reason) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), reason);
  const actual = Object.keys(value);
  check(actual.length === keys.length && actual.every(k => keys.includes(k)), reason);
}
function integer(n, min, max) { return Number.isSafeInteger(n) && n >= min && n <= max; }
function identifier(s) { return typeof s === 'string' && /^[A-Za-z0-9_.:-]{1,96}$/.test(s); }

/**
 * Grade bounded JSON from a trusted fixture observer against caller-owned pins.
 * `expected` is supplied independently, never copied from helper/model output.
 * See nightwatch-score.README.md for the exact schema and trust boundary.
 */
export function gradeNightwatch(json, expected) {
  try {
    object(expected, [...bindingKeys, 'capability', 'level', 'startTick'], 'invalid-expected-context');
    check(bindingKeys.every(k => identifier(expected[k])) && integer(expected.level, 1, 3) &&
      integer(expected.startTick, 0, 11998), 'invalid-expected-context');
    check(expected.capability === 'nightwatch-state-v1', 'unsupported-capability');
    check(typeof json === 'string', 'input-must-be-json-string');
    check(json.length <= NIGHTWATCH_LIMITS.bytes &&
      Buffer.byteLength(json, 'utf8') <= NIGHTWATCH_LIMITS.bytes, 'input-too-large');
    let input;
    try { input = JSON.parse(json); } catch { return reject('invalid-json'); }
    object(input, ['schema', 'sourceRevision', 'capability', 'level', 'outcome', 'samples'], 'invalid-envelope');
    check(input.schema === 'nightwatch-fixture/v1', 'unsupported-schema');
    check(input.sourceRevision === NIGHTWATCH_SOURCE, 'source-revision-mismatch');
    check(input.capability === expected.capability, 'unsupported-capability');
    check(integer(input.level, 1, 3), 'invalid-level');
    check(input.level === expected.level, 'foreign-wave');
    check(['cleared', 'campfire_failed', 'knocked_out', 'unfinished'].includes(input.outcome), 'invalid-outcome');
    check(Array.isArray(input.samples) && input.samples.length >= 2 &&
      input.samples.length <= NIGHTWATCH_LIMITS.samples, 'incomplete-or-oversized-samples');
    const ids = new Set();
    let mobIds, previous, startTick, fire = 8;
    for (let index = 0; index < input.samples.length; index++) {
      const s = input.samples[index];
      object(s, [...bindingKeys, 'id', 'tick', 'age', 'active', 'alive', 'campfire', 'fire', 'mobs'], 'invalid-sample');
      check(bindingKeys.every(k => s[k] === expected[k]), 'foreign-context');
      check(identifier(s.id) && !ids.has(s.id), 'invalid-or-duplicate-event-id');
      ids.add(s.id);
      check(integer(s.tick, 0, 11999) && s.age === index, 'invalid-time-window');
      if (index === 0) {
        check(s.tick === expected.startTick, 'foreign-wave');
        startTick = s.tick;
      }
      check(s.tick === startTick + index, 'missing-or-duplicate-tick');
      check(typeof s.active === 'boolean' && typeof s.alive === 'boolean', 'invalid-actor-state');
      check(s.campfire === 'SOUL_CAMPFIRE', 'missing-or-destroyed-campfire');
      check(integer(s.fire, 0, 8), 'invalid-fire-health');
      check(Array.isArray(s.mobs) && s.mobs.length === input.level + 1, 'incomplete-mob-state');
      const currentIds = new Set();
      for (const mob of s.mobs) {
        object(mob, ['id', 'dead', 'distanceSquaredToFire'], 'invalid-mob-state');
        check(identifier(mob.id) && !currentIds.has(mob.id), 'duplicate-or-invalid-mob-id');
        currentIds.add(mob.id);
        check(typeof mob.dead === 'boolean' && Number.isFinite(mob.distanceSquaredToFire) &&
          mob.distanceSquaredToFire >= 0 && mob.distanceSquaredToFire <= 1_000_000, 'invalid-mob-state');
      }
      if (index === 0) {
        mobIds = s.mobs.map(m => m.id);
        check(s.active && s.alive && s.fire === 8 && s.mobs.every(m => !m.dead), 'invalid-initial-state');
      } else {
        check(s.mobs.every((m, i) => m.id === mobIds[i]), 'changed-mob-roster-or-order');
        check(s.mobs.every((m, i) => !previous.mobs[i].dead || m.dead), 'resurrected-mob');
        // Combat.tick checks all-dead before age >1200 and before fire damage.
        const cleared = s.mobs.every(m => m.dead);
        const knockedOut = !s.alive;
        const unfinished = !knockedOut && !cleared && s.age > 1200;
        if (!knockedOut && !cleared && !unfinished && s.age % 20 === 0) {
          for (const mob of s.mobs) {
            if (!mob.dead && mob.distanceSquaredToFire < 5) fire--;
            if (fire === 0) break; // Source exits on the first lethal fire hit.
          }
        }
        check(s.fire === fire, 'fire-health-transition-mismatch');
        const outcome = knockedOut ? 'knocked_out' : cleared ? 'cleared' :
          unfinished ? 'unfinished' : fire === 0 ? 'campfire_failed' : null;
        const terminal = index === input.samples.length - 1;
        check(terminal ? outcome === input.outcome : outcome === null, 'terminal-outcome-mismatch');
        check(s.active === (outcome === null || outcome === 'cleared'), 'actor-active-state-mismatch');
      }
      previous = s;
    }
    const survived = input.outcome === 'cleared';
    return {
      ...resultBase, accepted: true, reason: 'complete-trusted-wave-evidence',
      score: { nightsSurvived: survived ? 1 : 0, campfireSurvived: fire > 0,
        waveSurvivalXP: survived ? 1 : 0, unbankedPotAdded: survived ? input.level : 0 },
      outcome: input.outcome, level: input.level, samples: input.samples.length,
    };
  } catch (error) {
    return reject(error.message);
  }
}
