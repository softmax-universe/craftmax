import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSpleef, SOURCE_REVISION } from './spleef-score.mjs';

const authority = Object.freeze({ actorId: 'player-a', episodeId: 'episode-a', worldId: 'world-a',
  policyId: 'policy-a', captureId: 'capture-a', sourceRevision: SOURCE_REVISION,
  channel: 'trusted-world-event', capability: 'spleef-move-bank-v1' });
const bindings = Object.fromEntries(['actorId', 'episodeId', 'worldId', 'policyId', 'captureId']
  .map(k => [k, authority[k]]));
// Authored, not a capture or helper trace. Explicit schedule and floor predicate
// are independent fixture construction, not calls into grader internals.
function fixture(endTick = 120, end = 'cleared', seed = 1) {
  let id = 0;
  const frames = [];
  for (let tick = 0; tick <= endTick; tick++) {
    const events = [];
    const event = (kind, amount) => events.push({ id: `event-${++id}`, kind, amount });
    if (tick > 0 && tick <= 120 && tick % 20 === 0) event('second-survived', 1);
    if (tick === 60 || tick === 120) event('phase-survived', 1);
    if (tick === 120) { event('rescues-conserved', 3); event('cleared', 1); }
    if (tick === endTick && end === 'banked') {
      event('cashed-in', tick < 120 ? 1 : 2); event('exit', 0);
    }
    const floor = Array.from({ length: 100 }, (_, i) => {
      const pattern = (Math.floor(i / 10) * 3 + i % 10 + ((seed % 5) + 5) % 5) % 5;
      if (tick >= 60 && pattern === 4 || tick >= 120 && pattern === 3) return 'AIR';
      if (tick >= 30 && pattern === 4 || tick >= 90 && pattern === 3) return 'RED_CONCRETE';
      return 'ICE';
    });
    // Follow an unthreatened tile; initial pose is fixed by source open().
    frames.push({ ...bindings, origin: 'trusted-world-event', tick, age: Math.min(tick, 120),
      x: 2.5, y: 96, z: 2.5, health: 20, online: true,
      active: !(tick === endTick && end === 'banked'), lethalDamage: false,
      snowballs: tick === endTick && end === 'banked' ? 0 : 3, floor, events,
      end: tick === endTick ? end : null });
  }
  return { schema: 'spleef-window/v1', sourceRevision: SOURCE_REVISION,
    game: 'SPLEEF', split: 'practice', level: 1, seed, frames };
}
function rejected(change, reason, input = fixture(), auth = authority) {
  change(input);
  const result = scoreSpleef(input, auth);
  assert.equal(result.valid, false, JSON.stringify(result));
  assert.equal(result.reason, reason);
  assert.equal(result.success, false);
  for (const k of ['survivalSeconds', 'phasesCompleted', 'bankedGlory', 'unbankedPot', 'conservedSnowballs'])
    assert.equal(result[k], 0);
}

test('complete phase set: 6 XP, 2 phases, 3 conserved, no automatic Glory', () => {
  assert.deepEqual(scoreSpleef(fixture(), authority), { valid: true, reason: 'cleared',
    evidence: 'offline-authored-fixture', success: true, survivalSeconds: 6,
    phasesCompleted: 2, phaseSetCompleted: true, bankedGlory: 0,
    unbankedPot: 2, conservedSnowballs: 3 });
});
for (const tick of [60, 84, 120, 121, 319]) test(`source banking boundary ${tick}`, () => {
  const r = scoreSpleef(fixture(tick, 'banked'), authority);
  assert.equal(r.valid, true, r.reason);
  assert.equal(r.bankedGlory, tick < 120 ? 1 : 2);
  assert.equal(r.survivalSeconds, tick < 120 ? Math.floor(tick / 20) : 6);
  assert.equal(r.phaseSetCompleted, tick >= 120);
  assert.equal(r.unbankedPot, 0);
});
for (const tick of [1, 59, 85, 119]) test(`reject bank outside window ${tick}`, () => {
  rejected(() => {}, 'bank-outside-window', fixture(tick, 'banked'));
});
test('no advancement past gate into level two', () => {
  rejected(() => {}, 'unsupported-level-transition', fixture(320, 'banked'));
});
for (const [field, value] of [['lethalDamage', true], ['online', false], ['health', 0]])
  test(`transition tick loss cannot bypass unsupported scope: ${field}`, () => {
    const f = fixture(320, 'eliminated'), last = f.frames.at(-1);
    last[field] = value; last.active = false; last.snowballs = 0;
    last.events = [{ id: 'loss-1', kind: 'forfeited', amount: 2 },
      { id: 'loss-2', kind: 'exit', amount: 0 }];
    rejected(() => {}, 'unsupported-level-transition', f);
  });
for (const seed of [-999999999, -5, -1, 0, 5, 999999999]) test(`floor seed ${seed}`, () => {
  assert.equal(scoreSpleef(fixture(120, 'cleared', seed), authority).valid, true);
});
test('complete actor loss retains XP but not pot; no last-beat survival credit', () => {
  const f = fixture(60, null);
  const last = f.frames.at(-1);
  last.y = 93.999; last.active = false; last.end = 'fell'; last.snowballs = 0;
  last.events = [{ id: 'loss-1', kind: 'forfeited', amount: 0 }, { id: 'loss-2', kind: 'exit', amount: 0 }];
  // Death happens before the first melt, so the warning floor remains.
  last.floor = f.frames.at(-2).floor.slice();
  const r = scoreSpleef(f, authority);
  assert.equal(r.valid, true, r.reason); assert.equal(r.success, false);
  assert.equal(r.survivalSeconds, 2); assert.equal(r.phasesCompleted, 0);
  assert.equal(r.bankedGlory, 0);
});
test('loss after first phase forfeits its pot', () => {
  const f = fixture(80, null), last = f.frames.at(-1);
  last.x = 10; last.active = false; last.end = 'left-ice'; last.snowballs = 0;
  last.events = [{ id: 'loss-1', kind: 'forfeited', amount: 1 }, { id: 'loss-2', kind: 'exit', amount: 0 }];
  const r = scoreSpleef(f, authority);
  assert.equal(r.valid, true, r.reason); assert.equal(r.survivalSeconds, 3);
  assert.equal(r.phasesCompleted, 1); assert.equal(r.unbankedPot, 0);
});
for (const [field, value] of [['y', 93.999], ['x', -0.001], ['x', 10], ['z', 10],
  ['health', 0], ['online', false]]) test(`cannot masquerade ${field}=${value} as survival`, () => {
  rejected(f => { f.frames[20][field] = value; }, 'elimination-masquerading-as-survival');
});
for (const [field, value] of [['x', 0], ['x', 9.999], ['z', 0], ['z', 9.999], ['y', 94]])
  test(`source exact non-loss boundary ${field}=${value}`, () => {
    const f = fixture(); f.frames[20][field] = value;
    assert.equal(scoreSpleef(f, authority).valid, true);
  });
test('missing initial or terminal never earns partial credit', () => {
  rejected(f => f.frames.shift(), 'noncontiguous-timestamp');
  rejected(f => f.frames.pop(), 'missing-terminal-state');
  rejected(f => { f.frames[0].x = 3.5; }, 'missing-initial-state');
});
test('complete means every tick, not occasional surviving samples', () => {
  rejected(f => f.frames.splice(21, 1), 'noncontiguous-timestamp');
  rejected(f => { f.frames[20].tick = 19; }, 'noncontiguous-timestamp');
  rejected(f => { f.frames[20].age = 21; }, 'noncontiguous-timestamp');
  for (const value of [NaN, Infinity, '20', 20.1, -1])
    rejected(f => { f.frames[20].tick = value; }, 'noncontiguous-timestamp');
});
for (const field of Object.keys(bindings)) test(`pin ${field} on every frame`, () => {
  rejected(f => { f.frames[45][field] = 'other'; }, 'capture-binding-changed');
});
test('helper report and unsupported capability are not world authority', () => {
  assert.equal(scoreSpleef(fixture()).reason, 'missing-trusted-authority');
  rejected(f => { f.frames[20].origin = 'helper-report'; }, 'untrusted-frame');
  rejected(() => {}, 'unsupported-capability', fixture(), { ...authority, capability: 'throw' });
  rejected(f => { f.frames[20].report = 'I survived'; }, 'invalid-frame-schema');
});
test('events must be complete, unique and backed by exact world schedule', () => {
  rejected(f => { f.frames[40].events[0].id = f.frames[20].events[0].id; }, 'duplicate-event');
  rejected(f => f.frames[60].events.pop(), 'event-world-mismatch');
  rejected(f => { f.frames[60].events[1].amount = 2; }, 'event-world-mismatch');
  rejected(f => f.frames[59].events.push({ id: 'fake', kind: 'phase-survived', amount: 1 }), 'event-world-mismatch');
  rejected(f => { f.frames[30].floor[0] = 'AIR'; }, 'storm-world-mismatch');
  rejected(f => { f.frames[60].floor = Array(100).fill('ICE'); }, 'storm-world-mismatch');
});
test('bounded validation and unsupported mechanics', () => {
  for (const value of [null, {}, 'success', []]) assert.equal(scoreSpleef(value, authority).valid, false);
  rejected(f => { f.frames = []; }, 'missing-or-oversized-window');
  rejected(f => { f.frames = Array(322).fill(f.frames[0]); }, 'missing-or-oversized-window');
  rejected(f => { f.frames[20].floor.pop(); }, 'incomplete-floor-state');
  rejected(f => { f.frames[20].x = NaN; }, 'invalid-world-state');
  rejected(f => { f.frames[20].snowballs = 2; }, 'unsupported-inventory-change');
  rejected(f => { f.seed = 1000000000; }, 'invalid-seed');
  rejected(f => { f.level = 2; }, 'unsupported-event-scope');
  rejected(f => { f.split = 'heldout'; }, 'unsupported-event-scope');
  rejected(f => { f.sourceRevision = 'other'; }, 'source-or-schema-mismatch');
  rejected(f => { f.frames[20].active = false; }, 'missing-elimination-evidence');
});
test('no data after terminal, wrong clear tick, or missing bank exit', () => {
  rejected(f => { f.frames[60].end = 'banked'; f.frames[60].active = false; f.frames[60].snowballs = 0;
    f.frames[60].events.push({ id: 'bank-1', kind: 'cashed-in', amount: 1 },
      { id: 'bank-2', kind: 'exit', amount: 0 }); }, 'evidence-after-terminal');
  rejected(f => { f.frames[119].end = 'cleared'; }, 'invalid-clear-terminal');
  rejected(f => { f.frames.at(-1).active = true; }, 'missing-bank-exit', fixture(60, 'banked'));
  rejected(f => { f.frames.at(-1).snowballs = 3; }, 'unsupported-inventory-change', fixture(60, 'banked'));
});
test('completion gate freezes storm and survival checks, but not lethal/disconnect loss', () => {
  const f = fixture(121, 'banked');
  f.frames[121].x = 10; f.frames[121].y = 93;
  assert.equal(scoreSpleef(f, authority).valid, true);
  rejected(i => { i.frames[121].online = false; }, 'elimination-masquerading-as-survival', f);
});
test('cancelled lethal damage eliminates at positive health and exit clears inventory', () => {
  const f = fixture(40, 'eliminated'), last = f.frames.at(-1);
  last.lethalDamage = true; last.active = false; last.snowballs = 0;
  last.events = [{ id: 'loss-1', kind: 'forfeited', amount: 0 }, { id: 'loss-2', kind: 'exit', amount: 0 }];
  const r = scoreSpleef(f, authority);
  assert.equal(r.valid, true, r.reason); assert.equal(r.success, false);
  assert.equal(r.survivalSeconds, 1);
  rejected(i => { i.frames.at(-1).snowballs = 3; }, 'unsupported-inventory-change', f);
});
test('sparse floor is absent evidence, not a safe unknown tile', () => {
  rejected(f => { delete f.frames[30].floor[4]; }, 'incomplete-floor-state');
});
test('pure function leaves input unchanged', () => {
  const f = fixture(), before = JSON.stringify(f);
  scoreSpleef(f, authority); assert.equal(JSON.stringify(f), before);
});
