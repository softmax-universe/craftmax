import test from 'node:test';
import assert from 'node:assert/strict';
import { gauntletMobTypes, scoreGauntletWave, GAUNTLET_LIMITS } from './gauntlet-score.mjs';

function fixture(roster = ['alice'], level = 1) {
  const context = { waveId: 'wave-1', level, roster,
    mobs: gauntletMobTypes(level).map((type, i) => ({ id: `mob-${i}`, type })) };
  const events = [];
  let age = 0;
  const add = (type, fields = {}) => {
    if (type === 'tick') age++;
    events.push({ waveId: context.waveId, seq: events.length + 1, age, type, ...fields });
  };
  const ticks = n => { for (let i = 0; i < n; i++) add('tick'); };
  const kill = (mobId, killer = 'alice') => add('mob_death', { mobId, killer });
  const clear = () => { for (const m of context.mobs) kill(m.id); add('tick'); };
  return { context, events, add, ticks, kill, clear, score: () => scoreGauntletWave(context, events) };
}

test('source spawn types: level+1, last husk at levels 2/3', () => {
  assert.deepEqual(gauntletMobTypes(1), ['ZOMBIE', 'SKELETON']);
  assert.deepEqual(gauntletMobTypes(2), ['ZOMBIE', 'SKELETON', 'HUSK']);
  assert.deepEqual(gauntletMobTypes(3), ['ZOMBIE', 'SKELETON', 'ZOMBIE', 'HUSK']);
});

test('clear requires every identified death then tick; awards active actors only', () => {
  for (const level of [1, 2, 3]) {
    const f = fixture(['alice', 'bob'], level);
    f.clear();
    const r = f.score();
    assert.equal(r.status, 'cleared'); assert.equal(r.evidence, 'offline');
    assert.equal(r.actors.alice.kills, level + 1);
    assert.equal(r.actors.bob.kills, 0);
    for (const a of Object.values(r.actors)) {
      assert.equal(a.waveXp, 1); assert.equal(a.stake, level);
    }
  }
});

test('empty final list is not evidence; despawn is not a death', () => {
  const f = fixture();
  f.context.entities = [];
  for (const m of f.context.mobs) f.add('mob_despawn', { mobId: m.id });
  f.add('tick');
  assert.equal(f.score().status, 'incomplete');
  assert.deepEqual(f.score().deadMobs, []);
  f.ticks(1200);
  assert.equal(f.score().status, 'lost');
  assert.equal(f.score().reason, 'unfinished wave');
});

test('foreign mobs do not count; foreign/environment kills count death but no actor credit', () => {
  const f = fixture();
  f.kill('foreign-mob'); f.add('tick');
  assert.equal(f.score().deadMobs.length, 0);
  f.kill('mob-0', 'outsider'); f.kill('mob-1', null); f.add('tick');
  assert.equal(f.score().status, 'cleared');
  assert.equal(f.score().actors.alice.kills, 0);
});

test('1200 is not timeout; all-dead wins even on tick 1201', () => {
  const f = fixture(); f.ticks(1200);
  assert.equal(f.score().status, 'incomplete');
  f.clear();
  assert.equal(f.score().status, 'cleared'); assert.equal(f.score().terminalAge, 1201);
  const g = fixture(); g.ticks(1201);
  assert.equal(g.score().status, 'lost'); assert.equal(g.score().terminalAge, 1201);
  g.kill('mob-0');
  assert.throws(g.score, /after terminal/);
});

test('deaths alone do not invent the completion tick', () => {
  const f = fixture(); f.kill('mob-0'); f.kill('mob-1');
  assert.equal(f.score().status, 'incomplete');
});

test('first solo knockdown recovers; second eliminates', () => {
  const f = fixture(); f.add('knockdown', { actor: 'alice' });
  assert.equal(f.score().actors.alice.soloRecoveries, 1);
  assert.equal(f.score().actors.alice.status, 'active');
  f.clear(); assert.equal(f.score().status, 'cleared');
  const g = fixture();
  g.add('knockdown', { actor: 'alice' }); g.add('knockdown', { actor: 'alice' });
  assert.equal(g.score().status, 'lost'); assert.equal(g.score().reason, 'knocked out');
});

test('team down is terminal; repeated damage on already down actor is ignored', () => {
  const f = fixture(['alice', 'bob']);
  f.add('knockdown', { actor: 'alice' }); f.add('knockdown', { actor: 'alice' });
  assert.equal(f.score().actors.alice.knockdowns, 1);
  f.add('knockdown', { actor: 'bob' });
  assert.equal(f.score().status, 'lost'); assert.equal(f.score().reason, 'whole team down');
});

test('revival requires standing teammate at target red block; does not reset downs', () => {
  const f = fixture(['alice', 'bob']);
  f.add('knockdown', { actor: 'alice' });
  f.add('revive', { actor: 'bob', target: 'alice', x: 4, y: 0, z: 4 });
  assert.equal(f.score().actors.bob.revives, 1);
  f.add('knockdown', { actor: 'alice' });
  assert.equal(f.score().actors.alice.status, 'lost');
  for (const m of f.context.mobs) f.kill(m.id, 'bob');
  f.add('tick');
  assert.equal(f.score().status, 'cleared');
  assert.equal(f.score().actors.alice.waveXp, 0);
  assert.equal(f.score().actors.bob.stake, 1);
});

test('downed teammate still receives source wave completion awards', () => {
  const f = fixture(['alice', 'bob']); f.add('knockdown', { actor: 'bob' }); f.clear();
  assert.equal(f.score().actors.bob.waveXp, 1);
});

test('source edge: second-down exit does not recheck an already-down remaining teammate', () => {
  const f = fixture(['alice', 'bob']);
  f.add('knockdown', { actor: 'bob' });
  f.add('revive', { actor: 'alice', target: 'bob', x: 5, y: 0, z: 4 });
  f.add('knockdown', { actor: 'alice' });
  f.add('knockdown', { actor: 'bob' });
  assert.equal(f.score().status, 'incomplete');
  assert.equal(f.score().actors.alice.status, 'down');
  assert.equal(f.score().actors.bob.status, 'lost');
  for (const m of f.context.mobs) f.kill(m.id, null);
  f.add('tick');
  assert.equal(f.score().status, 'cleared');
  assert.equal(f.score().actors.alice.waveXp, 1);
  assert.equal(f.score().actors.bob.waveXp, 0);
});

test('remaining solo actor gets first recovery after teammate exit', () => {
  const f = fixture(['alice', 'bob']);
  f.add('knockdown', { actor: 'alice' });
  f.add('revive', { actor: 'bob', target: 'alice', x: 4, y: 0, z: 4 });
  f.add('knockdown', { actor: 'alice' }); f.add('knockdown', { actor: 'bob' });
  assert.equal(f.score().actors.bob.soloRecoveries, 1);
});

test('missing/foreign/reordered history refuses rather than passing', () => {
  const f = fixture();
  assert.equal(f.score().status, 'incomplete');
  assert.throws(() => scoreGauntletWave(f.context), /bounded history/);
  f.clear();
  for (const mutate of [
    es => es.slice(1),
    es => es.map((e, i) => i === 0 ? { ...e, waveId: 'other' } : e),
    es => es.map((e, i) => i === 0 ? { ...e, seq: 2 } : e),
    es => es.map((e, i) => i === 2 ? { ...e, age: 2 } : e),
    es => es.map((e, i) => i === 0 ? { ...e, age: -1 } : e),
  ]) assert.throws(() => scoreGauntletWave(f.context, mutate(f.events)), /evidence/);
});

test('trusted identities, bounded manifest, and duplicate deaths are validated', () => {
  const f = fixture();
  for (const change of [ { level: 0 }, { level: 4 }, { roster: [] },
    { roster: ['alice', 'alice'] }, { mobs: [] },
    { mobs: [{ id: 'same', type: 'ZOMBIE' }, { id: 'same', type: 'SKELETON' }] },
    { mobs: [{ id: 'a', type: 'HUSK' }, { id: 'b', type: 'SKELETON' }] },
  ]) assert.throws(() => scoreGauntletWave({ ...f.context, ...change }, []), /evidence/);
  assert.throws(() => scoreGauntletWave(f.context, Array(GAUNTLET_LIMITS.events + 1).fill({})), /bounded/);
  f.kill('mob-0'); f.kill('mob-0'); assert.throws(f.score, /duplicate death/);
});

test('foreign, self, downed, eliminated and misplaced revivers are rejected', () => {
  for (const fields of [
    { actor: 'outsider', target: 'alice', x: 4, y: 0, z: 4 },
    { actor: 'alice', target: 'alice', x: 4, y: 0, z: 4 },
    { actor: 'alice', target: 'bob', x: 5, y: 0, z: 4 },
    { actor: 'bob', target: 'alice', x: 5, y: 0, z: 4 },
    { actor: 'bob', target: 'alice', x: 4, y: 1, z: 4 },
  ]) {
    const f = fixture(['alice', 'bob']); f.add('knockdown', { actor: 'alice' });
    f.add('revive', fields); assert.throws(f.score, /evidence/);
  }
  const f = fixture(); f.add('knockdown', { actor: 'outsider' }); assert.throws(f.score, /actor/);
});
