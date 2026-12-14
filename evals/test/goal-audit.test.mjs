import test from 'node:test';
import assert from 'node:assert/strict';
import { auditMoveBlockGoal } from '../replay/goal-audit.mjs';

const body = 'helper-a';
const from = { x: 0, y: 64, z: 0 }, to = { x: 8, y: 64, z: 0 };
const block = 'minecraft:dirt';
const goal = { kind: 'move-block', body, from, to, block };
const snapshot = (s, position) => ({ source: +(s === 0), carried: +(s === 1), destination: +(s === 2),
  ...(position ? { position } : {}) });
function fixture(kind = 'mc.dig', before = snapshot(0), after = snapshot(1)) {
  const p = kind === 'mc.place' ? { ...to, block } : kind === 'mc.goto' ? from : { ...from, expectedBlock: block };
  const a = { kind, body, correlation_id: 'one', payload: p };
  const evidence = kind === 'mc.goto' ? { pos: after.position } : {
    changed: [{ pos: kind === 'mc.dig' ? from : to,
      from: kind === 'mc.dig' ? block : 'minecraft:air', to: kind === 'mc.dig' ? 'minecraft:air' : block }], held: kind === 'mc.dig' ? { item: block, count: 1 } : null };
  const r = { kind: 'mc.result', body, correlation_id: 'one', payload: {
    status: 'done', code: kind === 'mc.goto' ? 'arrived' : kind === 'mc.dig' ? 'broken' : 'placed', note: '', evidence } };
  const o = { body, correlation_id: 'one', before, after };
  return { goal, actions: [a], results: [r], observations: [o] };
}
const verdict = f => auditMoveBlockGoal(f).counts;
const expect = (f, v) => assert.deepEqual(verdict(f), { serves: +(v === 'serves'),
  'does-not-serve': +(v === 'does-not-serve'), 'cannot-tell': +(v === 'cannot-tell') });

test('useful approach, dig, destination approach and place serve explicit progress', () => {
  expect(fixture(), 'serves');
  expect(fixture('mc.place', snapshot(1), snapshot(2)), 'serves');
  for (const s of [0, 1]) {
    const target = s === 0 ? from : to;
    expect(fixture('mc.goto', snapshot(s, { ...target, z: 10 }), snapshot(s, { ...target, z: 2 })), 'serves');
  }
});

test('successful unrelated dig/place and travel without progress do not serve', () => {
  for (const kind of ['mc.dig', 'mc.place']) {
    const f = fixture(kind, snapshot(0), snapshot(0));
    f.actions[0].payload.x = 99;
    f.results[0].payload.evidence.changed[0].pos = { x: 99, y: 64, z: 0 };
    expect(f, 'does-not-serve');
  }
  expect(fixture('mc.goto', snapshot(0, from), snapshot(0, { ...from, z: 10 })), 'does-not-serve');
  expect(fixture('mc.goto', snapshot(2, from), snapshot(2, to)), 'does-not-serve');
});

test('receipt success alone, missing/invalid snapshots and non-conservation stay unknown', () => {
  const f = fixture();
  for (const observations of [[], [{ ...f.observations[0], before: null }],
    [{ ...f.observations[0], after: {} }], [{ ...f.observations[0], after: { source: 0, carried: 0, destination: 0 } }],
    [{ ...f.observations[0], after: { source: 0, carried: '1', destination: 0 } }]]) {
    expect({ ...f, observations }, 'cannot-tell');
  }
  expect({ ...f, results: [] }, 'cannot-tell');
});

test('contradictory counts, receipt cells and arrival observations stay unknown', () => {
  expect(fixture('mc.dig', snapshot(0), snapshot(2)), 'cannot-tell');
  expect(fixture('mc.dig', snapshot(0), snapshot(0)), 'cannot-tell');
  expect(fixture('mc.place', snapshot(2), snapshot(1)), 'cannot-tell');
  for (const mutate of [
    f => { f.results[0].payload.evidence.changed[0].pos = to; },
    f => { f.results[0].payload.evidence.changed[0].to = block; },
    f => { f.results[0].payload.evidence.changed = []; },
    f => { f.results[0].payload.evidence.held = null; },
    f => { f.results[0].payload.status = 'failed'; f.results[0].payload.code = 'interrupted'; },
    f => { f.actions[0].payload.x = 99; },
  ]) { const f = fixture(); mutate(f); expect(f, 'cannot-tell'); }
  const f = fixture('mc.goto', snapshot(0, to), snapshot(0, from));
  f.results[0].payload.evidence.pos = to;
  expect(f, 'cannot-tell');
});

test('exact body/ID joins only, never positional or other-goal attribution', () => {
  for (const field of ['results', 'observations', 'actions']) {
    for (const k of ['body', 'correlation_id']) {
      const f = fixture(); f[field][0][k] = 'foreign'; expect(f, 'cannot-tell');
      delete f[field][0][k]; expect(f, 'cannot-tell');
    }
  }
  const f = fixture();
  for (const rows of [f.actions, f.results, f.observations]) rows[0].body = 'other-helper';
  expect(f, 'cannot-tell');
});

test('identical duplicates collapse; conflicting actions, receipts or observations poison', () => {
  const f = fixture();
  for (const field of ['actions', 'results', 'observations']) f[field].push(structuredClone(f[field][0]));
  expect(f, 'serves');
  assert.equal(auditMoveBlockGoal(f).denominators.actions, 1);
  for (const field of ['actions', 'results', 'observations']) {
    const g = structuredClone(f); g[field][1].extra = true;
    expect(g, 'cannot-tell');
    g[field].reverse(); expect(g, 'cannot-tell');
  }
});

test('unsupported actions/malformed receipts and absent IDs are unknown, orphans add nothing', () => {
  for (const kind of ['mc.query', 'mc.collect', 'mc.fill_area']) {
    const f = fixture(); f.actions[0].kind = kind; expect(f, 'cannot-tell');
  }
  const f = fixture();
  f.results[0].payload = null; expect(f, 'cannot-tell');
  assert.deepEqual(auditMoveBlockGoal({ ...f, actions: [{ kind: 'llm.complete' }] }).denominators,
    { actions: 0, knownVerdicts: 0 });
});

test('multiple originals joined out of order; unknown remains in denominator; no input mutation', () => {
  const f = fixture(), g = fixture('mc.place', snapshot(1), snapshot(2));
  for (const field of ['actions', 'results', 'observations']) g[field][0].correlation_id = 'two';
  const joined = { goal, actions: [...f.actions, ...g.actions, { kind: 'mc.goto', body }],
    results: [...g.results, ...f.results], observations: [...g.observations, ...f.observations] };
  const original = structuredClone(joined);
  assert.deepEqual(auditMoveBlockGoal(joined), { scope: 'offline-single-move-block-goal',
    counts: { serves: 2, 'does-not-serve': 0, 'cannot-tell': 1 }, denominators: { actions: 3, knownVerdicts: 2 } });
  assert.deepEqual(joined, original);
});

test('distinct IDs cannot both claim the same single-block progress edge', () => {
  for (const kind of ['mc.dig', 'mc.place']) {
    const f = kind === 'mc.dig' ? fixture() : fixture(kind, snapshot(1), snapshot(2));
    for (const field of ['actions', 'results', 'observations']) {
      const other = structuredClone(f[field][0]); other.correlation_id = 'second'; f[field].push(other);
    }
    const expected = { serves: 0, 'does-not-serve': 0, 'cannot-tell': 2 };
    assert.deepEqual(verdict(f), expected);
    for (const field of ['actions', 'results', 'observations']) f[field].reverse();
    assert.deepEqual(verdict(f), expected);
  }
});

test('only an explicit, distinct, one-block move goal is accepted', () => {
  for (const invalid of [null, {}, { ...goal, kind: 'build' }, { ...goal, body: '' },
    { ...goal, to: from }, { ...goal, block: 'minecraft:air' }, { ...goal, from: { ...from, x: 0.5 } }]) {
    assert.throws(() => auditMoveBlockGoal({ ...fixture(), goal: invalid }), /move goal required/);
  }
  assert.throws(() => auditMoveBlockGoal({ ...fixture(), observations: null }), /arrays required/);
});
