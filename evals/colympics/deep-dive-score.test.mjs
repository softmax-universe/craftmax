import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeDeepDive, SOURCE, MAX_OBSERVATIONS} from './deep-dive-score.mjs';
const clone = v => structuredClone(v);
function initial(level = 1, team = false) {
  return {source: SOURCE, level, runId: 'r1', floorId: 'f1', worldId: 'w1', seq: 10, tick: 20,
    players: [{actorId: 'a', connectionId: 'ca'}, ...(team ? [{actorId: 'b', connectionId: 'cb'}] : [])],
    pits: Array.from({length: level + 1}, (_, i) => i + 1)};
}
function row(t, k, result, {actor = 'a', stick = false, sneaking = false, seq = 11} = {}) {
  const size = 3 + t.level, a = k % size, z = Math.floor(k / size);
  return {id: `e${seq}`, seq, tick: 21, runId: t.runId, floorId: t.floorId, worldId: t.worldId,
    actorId: actor, connectionId: t.players.find(p => p.actorId === actor).connectionId,
    x: 2 + a + (t.players.length > 1 && a >= Math.floor(size / 2) ? 1 : 0), y: 95, z,
    held: stick ? 'stick' : 'other', sneaking, result};
}
function count(t, k) {
  const n = 3 + t.level;
  return t.pits.filter(p => Math.abs(p % n - k % n) <= 1
    && Math.abs(Math.floor(p / n) - Math.floor(k / n)) <= 1).length;
}
function full(t) {
  const n = 3 + t.level;
  return Array.from({length: n * n}, (_, k) => k).filter(k => !t.pits.includes(k)).map((k, i) => {
    const reader = t.players[(t.level - 1) % t.players.length].actorId;
    const actor = t.players.length === 1 || k % n < Math.floor(n / 2) ? reader
      : t.players.find(p => p.actorId !== reader).actorId;
    return row(t, k, {kind: 'opened', probesRemaining: 2, adjacentPits: count(t, k)}, {actor, seq: 11 + i});
  });
}
const grade = (t, observations) => gradeDeepDive({trusted: t, observations});
function invalid(t, obs, reason) {
  const g = grade(t, obs); assert.equal(g.status, 'invalid'); assert.equal(g.complete, false);
  assert.equal(g.score, 0); if (reason) assert.equal(g.reason, reason);
}
for (const level of [1, 2, 3]) for (const team of [false, true]) {
  test(`all safe cells, level ${level}, ${team ? 'team' : 'solo'}`, () => {
    const t = initial(level, team), before = clone(t), obs = full(t), tape = clone(obs);
    const g = grade(t, obs);
    assert.equal(g.status, 'complete'); assert.equal(g.score, 1);
    assert.equal(g.opened.length, (3 + level) ** 2 - level - 1);
    assert.equal(g.evidence, 'offline-only'); assert.equal(g.runnable, false);
    assert.deepEqual(t, before); assert.deepEqual(obs, tape);
  });
}
test('partial prefix gives unique safe fraction, not all pits required', () => {
  const t = initial(), obs = full(t).slice(0, 3), g = grade(t, obs);
  assert.equal(g.status, 'partial'); assert.equal(g.score, 3 / 14); assert.deepEqual(g.marked, []);
  assert.equal(grade(t, []).score, 0); assert.equal(grade(t, []).complete, false);
});
test('pit probe and safe probe each consume one; exhausted stick is unprobed loss', () => {
  const t = initial();
  const obs = [row(t, 1, {kind: 'marked', probesRemaining: 1}, {stick: true}),
    row(t, 0, {kind: 'opened', probesRemaining: 0, adjacentPits: 1}, {stick: true, seq: 12}),
    row(t, 2, {kind: 'lost', probesRemaining: 0}, {stick: true, seq: 13})];
  const g = grade(t, obs);
  assert.equal(g.status, 'lost'); assert.deepEqual(g.marked, [1]);
  assert.equal(g.score, 1 / 14); assert.equal(g.probesRemaining.a, 0);
  const wrong = clone(obs); wrong[2].result.kind = 'marked'; invalid(t, wrong);
  invalid(t, [...obs, row(t, 3, {kind: 'opened', probesRemaining: 0, adjacentPits: 1}, {seq: 14})], 'observation_after_terminal');
});
test('unprobed pit immediately loses solo', () => {
  const t = initial(); const g = grade(t, [row(t, 2, {kind: 'lost', probesRemaining: 2})]);
  assert.equal(g.status, 'lost'); assert.equal(g.score, 0);
});
test('fresh duplicate tile taps are ignored, repeated evidence IDs/sequences rejected', () => {
  const t = initial(), first = full(t)[0];
  const second = row(t, 0, {kind: 'ignored', probesRemaining: 2}, {seq: 12, stick: true});
  const g = grade(t, [first, second]); assert.equal(g.opened.length, 1); assert.equal(g.probesRemaining.a, 2);
  invalid(t, [first, first], 'duplicate_or_missing_id');
  const stale = clone(second); stale.seq = first.seq; invalid(t, [first, stale], 'stale_or_unordered_observation');
});
test('team separator, wrong half, bounds and wrong Y are source no-ops', () => {
  const t = initial(1, true), obs = [
    row(t, 3, {kind: 'ignored', probesRemaining: 2}),
    {...row(t, 0, {kind: 'ignored', probesRemaining: 2}, {seq: 12}), x: 4},
    {...row(t, 0, {kind: 'ignored', probesRemaining: 2}, {seq: 13}), y: 94},
    {...row(t, 0, {kind: 'ignored', probesRemaining: 2}, {seq: 14}), z: 4}];
  assert.deepEqual(grade(t, obs).opened, []);
  obs[0].result.kind = 'opened'; obs[0].result.adjacentPits = 0; invalid(t, obs);
});
test('own clue sharing only once; partner clue credit follows deduction', () => {
  const t = initial(1, true); t.pits = [1, 5];
  const obs = [row(t, 8, {kind: 'opened', probesRemaining: 2, adjacentPits: 1}),
    row(t, 1, {kind: 'marked', probesRemaining: 1}, {seq: 12, stick: true}),
    row(t, 5, {kind: 'marked', probesRemaining: 0}, {seq: 13, stick: true}),
    row(t, 9, {kind: 'opened', probesRemaining: 0, adjacentPits: 1}, {seq: 14}),
    row(t, 9, {kind: 'shared', probesRemaining: 0}, {seq: 15, sneaking: true}),
    row(t, 9, {kind: 'ignored', probesRemaining: 0}, {seq: 16, sneaking: true}),
    row(t, 10, {kind: 'opened', probesRemaining: 2, adjacentPits: 1}, {seq: 17, actor: 'b'})];
  const g = grade(t, obs); assert.equal(g.status, 'partial');
  assert.deepEqual(g.connectionCredit, {a: 1, b: 1});
});
test('competing shared clues credit Java HashSet bucket order, not insertion order', () => {
  const t = initial(1, true); t.pits = [1, 4];
  t.players.push({actorId: 'c', connectionId: 'cc'});
  const obs = [row(t, 13, {kind: 'opened', probesRemaining: 2, adjacentPits: 0}),
    row(t, 13, {kind: 'shared', probesRemaining: 2}, {seq: 12, sneaking: true}),
    row(t, 10, {kind: 'opened', probesRemaining: 2, adjacentPits: 0}, {seq: 13, actor: 'b'}),
    row(t, 10, {kind: 'shared', probesRemaining: 2}, {seq: 14, actor: 'b', sneaking: true}),
    row(t, 14, {kind: 'opened', probesRemaining: 2, adjacentPits: 0}, {seq: 15, actor: 'c'})];
  assert.deepEqual(grade(t, obs).connectionCredit, {a: 1, b: 2, c: 1});
});
test('malformed top-level values return invalid zero-score rather than throw', () => {
  for (const value of [null, undefined, [], 0, 'not evidence']) {
    const g = gradeDeepDive(value);
    assert.equal(g.status, 'invalid'); assert.equal(g.score, 0);
  }
});
test('after a team loss source uses solo translation for surviving player', () => {
  const t = initial(1, true);
  const obs = [row(t, 1, {kind: 'lost', probesRemaining: 2}),
    {...row(t, 3, {kind: 'opened', probesRemaining: 2, adjacentPits: 1}, {actor: 'b', seq: 12}), x: 5}];
  assert.deepEqual(grade(t, obs).opened, [3]);
});
test('wrong adjacent count, probe count and omitted evidence fail closed', () => {
  const t = initial(), obs = full(t);
  for (const mutate of [r => r.result.adjacentPits++, r => r.result.probesRemaining--,
    r => delete r.result, r => delete r.held, r => delete r.sneaking, r => r.x = 2.5,
    r => r.result.extra = true]) {
    const rows = clone(obs); mutate(rows[0]); invalid(t, rows);
  }
  invalid(t, undefined); assert.equal(gradeDeepDive().status, 'invalid');
});
test('stale, foreign, missing actor/world/floor/connection and terminal suffix rejected', () => {
  const t = initial(), obs = full(t);
  for (const key of ['actorId', 'connectionId', 'worldId', 'floorId', 'runId', 'id']) {
    for (const value of [undefined, 'foreign']) {
      if (key === 'id' && value === 'foreign') continue;
      const rows = clone(obs); rows[0][key] = value; invalid(t, rows);
    }
  }
  for (const [key, value] of [['tick', 19], ['tick', 12000], ['seq', 10], ['seq', NaN]]) {
    const rows = clone(obs); rows[0][key] = value; invalid(t, rows);
  }
  invalid(t, [...obs, row(t, 0, {kind: 'ignored', probesRemaining: 2}, {seq: 11 + obs.length})], 'observation_after_terminal');
});
test('trusted layout/roster/source must be initial, bounded and exact', () => {
  const t = initial();
  for (const mutate of [t => t.level = 0, t => t.level = 4, t => t.pits = [1],
    t => t.pits = [1, 1], t => t.pits = [0, 1], t => t.pits = [1, 15],
    t => t.pits = [1, 1.5], t => delete t.pits, t => t.source = 'latest',
    t => t.players.push(clone(t.players[0])), t => t.players = [],
    t => delete t.worldId, t => t.tick = -1]) {
    const bad = clone(t); mutate(bad); invalid(bad, []);
  }
  invalid(t, Array(MAX_OBSERVATIONS + 1).fill({}));
});
