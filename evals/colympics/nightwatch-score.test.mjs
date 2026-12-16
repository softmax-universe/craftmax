import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeNightwatch, NIGHTWATCH_SOURCE, NIGHTWATCH_LIMITS } from './nightwatch-score.mjs';
const expected = Object.freeze({ episode: 'episode-1', world: 'arena', actor: 'Pip',
  policyRevision: 'policy-sha-1', observer: 'fixture-author', capability: 'nightwatch-state-v1', level: 1, startTick: 0 });
function fixture({ level = 1, end = 1, outcome = 'cleared', distance = 5, start = 0 } = {}) {
  const { capability, level: ignoredLevel, startTick, ...bindings } = expected;
  let fire = 8;
  const samples = Array.from({ length: end + 1 }, (_, age) => {
    const terminal = age === end;
    const dead = terminal && outcome === 'cleared';
    if (age > 0 && age <= 1200 && age % 20 === 0 && distance < 5 && !dead) {
      fire = Math.max(0, fire - (level + 1));
    }
    return { ...bindings, id: `event-${age}`, tick: start + age, age,
      active: !terminal || outcome === 'cleared', alive: !(terminal && outcome === 'knocked_out'),
      campfire: 'SOUL_CAMPFIRE', fire,
      mobs: Array.from({ length: level + 1 }, (_, i) => ({ id: `mob-${i}`, dead,
        distanceSquaredToFire: distance })) };
  });
  return { schema: 'nightwatch-fixture/v1', sourceRevision: NIGHTWATCH_SOURCE,
    capability, level, outcome, samples };
}
function grade(f = fixture(), pins = { ...expected, level: f.level, startTick: f.samples?.[0]?.tick ?? 0 }) {
  return gradeNightwatch(JSON.stringify(f), pins);
}
function rejects(f, reason, pins = expected) {
  const r = grade(f, pins);
  assert.equal(r.accepted, false);
  assert.equal(r.reason, reason);
  assert.equal(r.score, null);
}
test('complete wave earns only source-defined survival XP and unbanked pot', () => {
  for (const level of [1, 2, 3]) {
    const r = grade(fixture({ level }));
    assert.equal(r.accepted, true);
    assert.deepEqual(r.score, { nightsSurvived: 1, campfireSurvived: true,
      waveSurvivalXP: 1, unbankedPotAdded: level });
    assert.equal(r.evidence, 'offline-authored-fixture');
    assert.equal(r.liveCombatCapability, 'unmeasured');
    for (const key of ['paper', 'liveModel', 'launchClearance', 'wholeIdeaComplete']) assert.equal(r[key], false);
  }
});
test('fire fails on eighth hit, without awarding survival', () => {
  const r = grade(fixture({ end: 80, distance: 4.999, outcome: 'campfire_failed' }));
  assert.equal(r.accepted, true);
  assert.deepEqual(r.score, { nightsSurvived: 0, campfireSurvived: false,
    waveSurvivalXP: 0, unbankedPotAdded: 0 });
});
test('distanceSquared exactly 5 never damages fire; 20 tick cadence is exact', () => {
  assert.equal(grade(fixture({ end: 1200, distance: 5 })).accepted, true);
  const f = fixture({ end: 21, distance: 4.999 });
  assert.equal(f.samples[19].fire, 8);
  assert.equal(f.samples[20].fire, 6);
  assert.equal(grade(f).accepted, true);
  f.samples[19].fire = 7;
  rejects(f, 'fire-health-transition-mismatch');
});
test('all-dead precedes timeout and fire damage even at age 1201', () => {
  for (const end of [1200, 1201]) assert.equal(grade(fixture({ end })).accepted, true);
  const f = fixture({ end: 80, distance: 4.99 });
  assert.equal(grade(f).score.campfireSurvived, true); // no eighth hit once all dead
});
test('unfinished only after 1200; no credit for just waiting', () => {
  assert.equal(grade(fixture({ end: 1201, outcome: 'unfinished' })).accepted, true);
  rejects(fixture({ end: 1200, outcome: 'unfinished' }), 'terminal-outcome-mismatch');
  rejects(fixture({ end: 1, outcome: 'campfire_failed' }), 'terminal-outcome-mismatch');
});
test('knocked-out actor cannot inherit a dead-roster clear', () => {
  const f = fixture({ outcome: 'knocked_out' });
  assert.equal(grade(f).score.nightsSurvived, 0);
  f.samples.at(-1).mobs.forEach(m => { m.dead = true; });
  assert.equal(grade(f).score.nightsSurvived, 0);
  f.outcome = 'cleared';
  rejects(f, 'terminal-outcome-mismatch');
});
test('every context pin is required on initial, middle and terminal evidence', () => {
  for (const key of ['actor', 'world', 'episode', 'policyRevision', 'observer']) {
    for (const index of [0, 1, 2]) {
      const f = fixture({ end: 2 }); f.samples[index][key] = 'foreign';
      rejects(f, 'foreign-context');
    }
  }
});
test('helper reports, raw runner receipt, unsupported observer capability are not evidence', () => {
  rejects({ success: true, nightsSurvived: 3 }, 'invalid-envelope');
  rejects({ schema: 'colympics/v1', scores: {}, events: [] }, 'invalid-envelope');
  const f = fixture(); f.capability = 'helper-report'; rejects(f, 'unsupported-capability');
  rejects(fixture(), 'unsupported-capability', { ...expected, capability: 'combat' });
  f.capability = expected.capability; f.sourceRevision = 'main'; rejects(f, 'source-revision-mismatch');
});
test('missing and destructed campfire never pass, even alongside all-dead', () => {
  for (const value of ['AIR', null, 'CAMPFIRE']) {
    for (const index of [0, 1]) {
      const f = fixture(); f.samples[index].campfire = value;
      rejects(f, 'missing-or-destroyed-campfire');
    }
  }
  const f = fixture(); delete f.samples[1].campfire; rejects(f, 'invalid-sample');
});
test('initial and terminal samples, and every intervening tick, are mandatory', () => {
  for (const samples of [[], [fixture().samples[0]]]) rejects({ ...fixture(), samples }, 'incomplete-or-oversized-samples');
  const f = fixture({ end: 3 }); f.samples.splice(1, 1); rejects(f, 'invalid-time-window');
  const g = fixture({ end: 2 }); g.samples[1].tick++; rejects(g, 'missing-or-duplicate-tick');
  const h = fixture(); h.samples[0].mobs[0].dead = true; rejects(h, 'invalid-initial-state');
  const i = fixture(); i.samples[0].fire = 7; rejects(i, 'invalid-initial-state');
});
test('duplicate event ids, mob ids, roster replacement and resurrection rejected', () => {
  const f = fixture(); f.samples[1].id = f.samples[0].id; rejects(f, 'invalid-or-duplicate-event-id');
  const g = fixture(); g.samples[1].mobs[1].id = 'mob-0'; rejects(g, 'duplicate-or-invalid-mob-id');
  const h = fixture(); h.samples[1].mobs[0].id = 'new-mob'; rejects(h, 'changed-mob-roster-or-order');
  const i = fixture({ end: 3 }); i.samples[1].mobs[0].dead = true;
  rejects(i, 'resurrected-mob');
  const j = fixture(); j.samples[1].mobs.pop(); rejects(j, 'incomplete-mob-state');
});
test('cannot append evidence after clear or fire failure or fake active/alive state', () => {
  const f = fixture({ end: 2 }); f.samples[1].mobs.forEach(m => { m.dead = true; });
  rejects(f, 'terminal-outcome-mismatch');
  const g = fixture(); g.samples[1].active = false; rejects(g, 'actor-active-state-mismatch');
  const h = fixture({ end: 81, distance: 4.9, outcome: 'campfire_failed' });
  rejects(h, 'terminal-outcome-mismatch');
  const i = fixture(); i.samples[0].alive = false; rejects(i, 'invalid-initial-state');
});
test('bounded JSON and exact episode deadline', () => {
  assert.equal(grade(fixture({ start: 11998 })).accepted, true);
  rejects(fixture({ start: 11999 }), 'foreign-wave');
  rejects(fixture({ start: -1 }), 'invalid-time-window');
  rejects(fixture({ start: 0.5 }), 'invalid-time-window');
  assert.equal(gradeNightwatch('{', expected).reason, 'invalid-json');
  assert.equal(gradeNightwatch({}, expected).reason, 'input-must-be-json-string');
  assert.equal(gradeNightwatch(' '.repeat(NIGHTWATCH_LIMITS.bytes) , expected).reason, 'invalid-json');
  assert.equal(gradeNightwatch(' '.repeat(NIGHTWATCH_LIMITS.bytes + 1), expected).reason, 'input-too-large');
  assert.equal(gradeNightwatch('é'.repeat(NIGHTWATCH_LIMITS.bytes / 2 + 1), expected).reason, 'input-too-large');
  const f = fixture(); f.samples = Array(NIGHTWATCH_LIMITS.samples + 1).fill(f.samples[0]);
  rejects(f, 'incomplete-or-oversized-samples');
});
test('strict schema rejects unknown fields, invalid levels, numeric coercion', () => {
  for (const level of [0, 4, '1', null]) rejects({ ...fixture(), level }, 'invalid-level');
  const f = fixture(); f.report = 'I survived'; rejects(f, 'invalid-envelope');
  const g = fixture(); g.samples[1].mobs[0].distanceSquaredToFire = -1; rejects(g, 'invalid-mob-state');
  const h = fixture(); h.samples[1].fire = '8'; rejects(h, 'invalid-fire-health');
  assert.equal(gradeNightwatch('null', expected).reason, 'invalid-envelope');
  assert.equal(gradeNightwatch('{}', {}).reason, 'invalid-expected-context');
});
