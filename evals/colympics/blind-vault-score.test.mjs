import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeBlindVault, BLIND_VAULT_SOURCE, BLIND_VAULT_CAPABILITY } from './blind-vault-score.mjs';

function fixture({ level = 1, count = 2, lamps = 1, idle = 0 } = {}) {
  const roster = Array.from({ length: count }, (_, i) => ({ actorId: `seat-${i}`, policyId: `policy-${i}` }));
  const trusted = { capability: BLIND_VAULT_CAPABILITY, sourceRevision: BLIND_VAULT_SOURCE,
    episodeId: 'episode-1', worldId: 'world-1', level, roster };
  const guide = (level - 1) % count;
  const actors = (x, initial = false) => roster.map((a, i) => ({ ...a,
    x: initial || (count > 1 && i === guide) ? 0 : x,
    z: i === guide && count > 1 ? -3 : initial ? (count === 1 ? 1 : 0) : 1,
    safeLane: initial || (count > 1 && i === guide) || x === 0 ? null : 1, active: true }));
  const records = [];
  const add = (type, tick, rest) => records.push({ type, seq: records.length, tick,
    episodeId: trusted.episodeId, worldId: trusted.worldId, ...rest });
  add('initial', 0, { actors: actors(0, true), signalsRemaining: 5 });
  for (let i = 0; i < lamps; i++) add('lamp', 0, { ...roster[guide], lamp: i % 4, signalsRemaining: 4 - i });
  for (let tick = 1; tick <= idle; tick++) add('tick', tick, { actors: actors(0), signalsRemaining: 5 - lamps, trapActivated: false });
  for (let x = 1; x <= 3 + level; x++) add('tick', idle + x, { actors: actors(x), signalsRemaining: 5 - lamps, trapActivated: false });
  add('terminal', idle + 3 + level, { reason: 'Vault crossed', signalsRemaining: 5 - lamps, trapActivated: false });
  return { input: { schema: 'blind-vault-fixture/v1', evidence: 'offline-authored-fixture', records }, trusted };
}
const grade = f => gradeBlindVault(f.input, f.trusted);
function refuse(f, pattern) {
  const r = grade(f);
  assert.equal(r.accepted, false);
  assert.equal(r.evidence, 'offline-authored-fixture');
  assert.equal(r.metrics, null);
  assert.match(r.reason, pattern);
}
function renumber(f) { f.input.records.forEach((r, i) => r.seq = i); }

test('one fixed-roster vault: source-faithful metrics, no banked Glory claim', () => {
  const r = grade(fixture());
  assert.equal(r.accepted, true);
  assert.deepEqual(r.metrics, { level: 1, columns: 4, walkers: 1, steps: 4,
    signalsUsed: 1, signalsRemaining: 4, perActor: [0, 1].map(i => ({ actorId: `seat-${i}`,
      vaultsCrossed: 1, unbankedPotIncrement: 1, signalsRemainingAtClear: 4,
      efficientCrossing: true, observedLampLaneCombinations: 1 })) });
});
for (const level of [1, 2, 3]) for (const count of [1, 2, 3, 4]) {
  test(`guide rotation / complete roster level=${level} seats=${count}`, () => {
    const r = grade(fixture({ level, count, lamps: 0 }));
    assert.equal(r.accepted, true);
    assert.equal(r.metrics.steps, (3 + level) * (count === 1 ? 1 : count - 1));
    for (const a of r.metrics.perActor) {
      assert.equal(a.efficientCrossing, count > 1);
      assert.equal(a.observedLampLaneCombinations, 0);
    }
  });
}
test('five shared signals allowed; sixth refused; efficiency is strictly less than columns', () => {
  for (const [level, used, efficient] of [[1, 3, true], [1, 4, false], [1, 5, false], [2, 5, false], [3, 5, true]]) {
    const r = grade(fixture({ level, lamps: used }));
    assert.equal(r.accepted, true);
    assert.equal(r.metrics.signalsRemaining, 5 - used);
    assert.equal(r.metrics.perActor[0].efficientCrossing, efficient);
  }
  refuse(fixture({ lamps: 6 }), /bounded integer|budget exhausted/);
});
test('solo never earns connection or self-discovery', () => {
  const r = grade(fixture({ count: 1, lamps: 2 }));
  assert.equal(r.accepted, true);
  assert.equal(r.metrics.perActor[0].efficientCrossing, false);
  assert.equal(r.metrics.perActor[0].observedLampLaneCombinations, 0);
});
test('last lamp wins; discovery consumed once per walker rather than each step', () => {
  const r = grade(fixture({ count: 4, lamps: 5 }));
  assert.equal(r.accepted, true);
  assert.deepEqual(r.metrics.perActor.map(a => a.observedLampLaneCombinations), [1, 1, 1, 1]);
});
test('no mutation of host context or evidence', () => {
  const f = fixture(); const before = structuredClone(f);
  assert.deepEqual(grade(f), grade(f));
  assert.deepEqual(f, before);
});
const mutations = [
  ['missing terminal', f => f.input.records.pop(), /terminal/],
  ['helper success prose', f => f.input = { success: true }, /fields/],
  ['wrong evidence level', f => f.input.evidence = 'Paper', /offline fixture/],
  ['unsupported capability', f => f.trusted.capability = 'helper-report', /capability/],
  ['wrong revision', f => f.trusted.sourceRevision = 'main', /revision/],
  ['foreign world', f => f.input.records[2].worldId = 'other', /world/],
  ['foreign episode', f => f.input.records[2].episodeId = 'other', /episode/],
  ['foreign actor', f => f.input.records[2].actors[1].actorId = 'other', /actor/],
  ['policy swap', f => f.input.records[2].actors[1].policyId = 'new-policy', /policy/],
  ['missing walker', f => f.input.records[2].actors.pop(), /array/],
  ['duplicate actor', f => f.input.records[2].actors[1] = { ...f.input.records[2].actors[0] }, /duplicate/],
  ['inactive actor', f => f.input.records[2].actors[1].active = false, /inactive/],
  ['trap bit', f => f.input.records[2].trapActivated = true, /trap/],
  ['unsafe lane', f => f.input.records[2].actors[1].z = 2, /unsafe lane/],
  ['unobserved lane', f => f.input.records[2].actors[1].safeLane = null, /safeLane/],
  ['skipped column', f => f.input.records[2].actors[1].x = 2, /skipped column/],
  ['terminal before crossing', f => { f.input.records.splice(2, 4); renumber(f); }, /terminal/],
  ['helper terminal', f => f.input.records.at(-1).reason = 'helper says done', /not a vault clear/],
  ['terminal trap', f => f.input.records.at(-1).trapActivated = true, /trap/],
  ['terminal tick mismatch', f => f.input.records.at(-1).tick++, /terminal/],
  ['duplicate sequence', f => f.input.records[2].seq--, /sequence/],
  ['duplicate tick', f => f.input.records[3].tick--, /tick/],
  ['missing tick', f => f.input.records[3].tick++, /tick/],
  ['out-of-order lamp', f => f.input.records[1].tick++, /lamp tick/],
  ['wrong guide', f => Object.assign(f.input.records[1], f.trusted.roster[1]), /non-guide/],
  ['guide policy swap', f => f.input.records[1].policyId = 'new', /policy/],
  ['counter mismatch', f => f.input.records[2].signalsRemaining = 5, /counter mismatch/],
  ['bad initial', f => f.input.records[0].actors[1].x = 1, /initial/],
  ['duplicate initial', f => f.input.records[2].type = 'initial', /fields/],
  ['extra key', f => f.input.records[2].report = 'success', /fields/],
  ['sparse records', f => delete f.input.records[2], /dense/],
  ['oversized records', f => f.input.records.length = 12008, /bounded array/],
  ['oversized roster', f => f.trusted.roster.push(...f.trusted.roster, ...f.trusted.roster), /array/],
  ['duplicate roster', f => f.trusted.roster[1] = f.trusted.roster[0], /duplicate roster/],
];
for (const [name, mutate, reason] of mutations) test(`refuse ${name}`, () => {
  const f = fixture(); mutate(f); refuse(f, reason);
});
for (const n of [NaN, Infinity, -Infinity, -1, 1.5, '4', null, Number.MAX_SAFE_INTEGER + 1]) {
  test(`refuse invalid numeric fields: ${String(n)}`, () => {
    for (const field of ['tick', 'seq', 'signalsRemaining']) {
      const f = fixture(); f.input.records[2][field] = n; refuse(f, /integer/);
    }
    const f = fixture(); f.input.records[2].actors[1].x = n; refuse(f, /integer|untraversed lane/);
  });
}
test('late duplicate terminal and post-clear lamp are refused', () => {
  const f = fixture(); f.input.records.push({ ...f.input.records.at(-1) }); renumber(f);
  refuse(f, /after terminal/);
  const g = fixture(); g.input.records.splice(-1, 0, { ...g.input.records[1], tick: 4 }); renumber(g);
  refuse(g, /terminal required immediately/);
});
test('all walkers required and contradictory per-column lanes refused', () => {
  const f = fixture({ count: 3 });
  f.input.records.at(-2).actors[2].x = 3;
  f.input.records.at(-2).actors[2].safeLane = null;
  refuse(f, /terminal/);
  const g = fixture({ count: 3 });
  g.input.records[2].actors[2].safeLane = 2;
  g.input.records[2].actors[2].z = 2;
  refuse(g, /inconsistent observed lane/);
});
test('lane generation allows extrema but not a jump from 0 to 2', () => {
  for (const lane of [0, 2]) {
    const f = fixture();
    for (const r of f.input.records.filter(r => r.type === 'tick')) {
      r.actors[1].z = lane; r.actors[1].safeLane = lane;
    }
    assert.equal(grade(f).accepted, true);
  }
  const f = fixture();
  f.input.records[2].actors[1].safeLane = 0; f.input.records[2].actors[1].z = 0;
  f.input.records[3].actors[1].safeLane = 2; f.input.records[3].actors[1].z = 2;
  refuse(f, /impossible adjacent lanes/);
});
test('stationary/backtracking samples retain progress, do not invent extra steps', () => {
  const f = fixture();
  const r = structuredClone(f.input.records[2]);
  r.actors[1].x = 0; r.actors[1].safeLane = null;
  f.input.records.splice(3, 0, r); renumber(f);
  for (let i = 3; i < f.input.records.length; i++) f.input.records[i].tick++;
  assert.equal(grade(f).accepted, true);
  assert.equal(grade(f).metrics.steps, 4);
});
test('exact complete tape limit: final event tick 11999 accepted, 12000 refused', () => {
  const f = fixture({ lamps: 5, idle: 11995 });
  assert.equal(f.input.records.length, 12006);
  assert.equal(grade(f).accepted, true);
  refuse(fixture({ idle: 11996 }), /integer/);
});
test('invalid envelope, accessors, unknown kinds and unsafe identifiers fail closed', () => {
  for (const value of [undefined, null, [], 1, 'success']) refuse({ input: value, trusted: fixture().trusted }, /object/);
  const f = fixture();
  Object.defineProperty(f.input, 'schema', { get() { throw new Error('must not read accessor'); } });
  refuse(f, /data fields/);
  const g = fixture(); g.input.records[1].type = '__proto__'; refuse(g, /unknown record/);
  const h = fixture(); h.trusted.worldId = 'x'.repeat(129); refuse(h, /identifier/);
});
