import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DecisionPrinciples} from '../principles.js';

const scope = {owner:'owner-a', world:'village-a'};
const context = {enabled:true, ...scope, actor:scope.owner, ownerOnline:true, stopped:false,
  allowedJobs:['wood', 'iron-shield']};
const episode = (cycle, resourceDelta = 0, goalDelta = 0, extra = {}) => ({
  id:`episode:${cycle}`, cycle, day:Math.floor(cycle / 2), principle:'principle:1',
  job:'wood', resourceDelta, goalDelta, ...extra});
function seeded(options, alternative = {job:'iron-shield', rationale:'Restore defenses before expansion'}) {
  const store = new DecisionPrinciples(scope, options);
  assert.equal(store.add({job:'wood', rationale:'Maintain wood stock', alternative,
    evidence:episode(0, 16, 0.4)}, context).status, 'added');
  return store;
}

test('multi-day depletion simulation shifts advisory allocation within two days', async () => {
  // Pure simulation: no Paper, model, or adapter receipts. A fixed owner-supplied
  // alternative encodes the defense priority; the detector does not infer prose.
  let store = seeded();
  const days = [
    {cycle:1, day:0, wood:8, goal:0.2, nightThreat:1},
    {cycle:2, day:1, wood:3, goal:0.05, nightThreat:2},
    {cycle:3, day:1, wood:0, goal:0, nightThreat:3},
  ];
  const allocations = [];
  let result;
  for (const d of days) {
    allocations.push(store.recommend(context).job);
    result = store.observe(episode(d.cycle, d.wood, d.goal, {day:d.day}), context);
    // Simulate day-boundary process restart via the exact JSON checkpoint.
    store = DecisionPrinciples.restore(JSON.parse(JSON.stringify(store.snapshot())), scope);
  }
  assert.deepEqual(allocations, ['wood', 'wood', 'wood']);
  assert.equal(result.status, 'revised');
  assert.equal(result.replacement.job, 'iron-shield');
  assert.deepEqual(result.replacement.evidence.map(e => e.id), ['episode:1', 'episode:2', 'episode:3']);
  assert.equal(store.recommend(context).job, 'iron-shield');
  assert.ok(days.at(-1).day - days[0].day < 2);
  assert.equal(store.snapshot().principles[0].status, 'revised');
  assert.equal(store.snapshot().principles[0].replacement, result.replacement.id);
  assert.equal(store.observe(episode(4, 4, 0.5, {principle:result.replacement.id, job:'iron-shield'}), context).status, 'observed');
});

test('retire without alternative, bounded evidence and no repeated review', () => {
  const store = seeded({cycles:3}, null);
  for (let n = 1; n <= 10; n++) assert.equal(store.observe(episode(n, 4, 0.2), context).status, 'observed');
  assert.equal(store.snapshot().principles[0].evidence.length, 8);
  assert.equal(store.observe(episode(11, 2, 0.1), context).status, 'observed');
  assert.equal(store.observe(episode(12, 0, 0), context).status, 'retired');
  assert.equal(store.recommend(context), null);
  assert.equal(store.observe(episode(13), context).status, 'unknown-principle');
});

test('flat zero deltas are stasis but positive production or goal progress is not', () => {
  for (const [resource, goal, expected] of [[0, 0, 'revised'], [2, 0, 'observed'], [0, 0.1, 'observed']]) {
    const s = seeded();
    let r;
    for (let n = 1; n <= 3; n++) r = s.observe(episode(n, resource, goal), context);
    assert.equal(r.status, expected);
  }
});

test('strictly consecutive same macro-job and principle; increasing deltas break stasis', () => {
  const s = seeded();
  for (const [n, delta] of [[1, 3], [2, 0], [4, 0], [5, 1], [6, 0]]) {
    assert.equal(s.observe(episode(n, delta), context).status, 'observed');
  }
  assert.equal(s.observe(episode(7, 0), context).status, 'revised');
  const other = seeded();
  assert.equal(other.observe(episode(1, 2), context).status, 'observed');
  assert.equal(other.add({job:'iron-shield', rationale:'Defense', evidence:episode(2, 0, 0,
    {principle:'principle:2', job:'iron-shield'})}, context).status, 'added');
  assert.equal(other.observe(episode(3), context).status, 'observed');
  assert.equal(other.observe(episode(4), context).status, 'observed');
});

test('duplicates, backward time and unknown jobs do not count as evidence', () => {
  const s = seeded();
  s.observe(episode(1), context);
  const before = s.snapshot();
  assert.equal(s.observe(episode(1), context).status, 'stale');
  assert.equal(s.observe(episode(2, 0, 0, {day:0, job:'other'}), context).status, 'unknown-principle');
  assert.deepEqual(s.snapshot(), before);
  s.observe(episode(2), context);
  assert.equal(s.observe(episode(3, 0, 0, {day:0}), context).status, 'stale');
});

test('owner/delegation/Stop/offline refusals are inert, persisted state grants no authority', () => {
  const s = seeded();
  const before = s.snapshot();
  for (const c of [{}, {...context, enabled:false}, {...context, ownerOnline:false},
    {...context, stopped:true}, {...context, world:'foreign'}, {...context, owner:'foreign'},
    {...context, actor:'visitor'}, {...context, actor:'delegate', delegation:{enabled:true, epoch:'e1',
      delegates:['delegate'], dataClass:'adult'}, delegationEpoch:'old'}]) {
    assert.equal(s.observe(episode(1), c).status, 'refused');
    assert.equal(s.add({job:'wood'}, c).status, 'refused');
    assert.equal(s.recommend(c), null);
    assert.deepEqual(s.snapshot(), before);
  }
  const delegated = {...context, actor:'delegate', delegationEpoch:'e1', delegation:{enabled:true,
    epoch:'e1', delegates:['delegate'], dataClass:'adult'}};
  assert.equal(s.observe(episode(1), delegated).status, 'observed');
  assert.equal(s.observe(episode(2), {...delegated, delegation:{...delegated.delegation, enabled:false}}).status, 'refused');
  assert.equal(s.observe(episode(2), {...delegated, delegation:{...delegated.delegation, dataClass:'minor'}}).status, 'refused');
  assert.equal(s.recommend({...context, allowedJobs:['other']}), null);
});

test('atomic disk checkpoint preserves evidence/window, detached snapshots, scope validation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'principles-'));
  try {
    const path = join(dir, 'strategy.json'), s = seeded();
    s.observe(episode(1, 3, 0.2), context);
    s.observe(episode(2, 1, 0.1), context);
    await s.save(path);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    const restored = await DecisionPrinciples.load(path, scope);
    assert.deepEqual(restored.snapshot(), s.snapshot());
    assert.equal(restored.observe(episode(3), context).status, 'revised');
    await restored.save(path);
    assert.equal((await DecisionPrinciples.load(path, scope)).recommend(context).job, 'iron-shield');
    await assert.rejects(DecisionPrinciples.load(path, {...scope, owner:'foreign'}), /scope/);
    const detached = s.snapshot(); detached.principles[0].job = 'other';
    assert.equal(s.recommend(context).job, 'wood');
    await writeFile(path, '{');
    await assert.rejects(DecisionPrinciples.load(path, scope));
    await writeFile(path, ' '.repeat(262145));
    await assert.rejects(DecisionPrinciples.load(path, scope), /too large/);
    await assert.rejects(s.save(join(dir, 'missing', 'strategy.json')));
  } finally { await rm(dir, {recursive:true, force:true}); }
});

test('bounded configuration and malformed snapshot/episode inputs fail closed', () => {
  for (const options of [{cycles:1}, {cycles:9}, {resourceFloor:-1}, {goalFloor:NaN}]) {
    assert.throws(() => new DecisionPrinciples(scope, options));
  }
  const s = seeded();
  const before = s.snapshot();
  for (const bad of [{resourceDelta:NaN}, {goalDelta:Infinity}, {cycle:1.2}, {id:'raw prose !'}, {extra:true}]) {
    assert.throws(() => s.observe({...episode(1), ...bad}, context));
    assert.deepEqual(s.snapshot(), before);
  }
  for (const mutate of [s => { s.version = 2; }, s => { s.window = [episode(9)]; },
    s => { s.principles[0].status = 'revised'; }, s => { s.principles[0].evidence[0].cycle = 100; },
    s => { s.principles.push(s.principles[0]); }]) {
    const snapshot = s.snapshot(); mutate(snapshot);
    assert.throws(() => DecisionPrinciples.restore(snapshot, scope));
  }
});

test('restore rejects same-job alternatives and stasis windows without matching evidence', () => {
  const s = seeded();
  const sameJob = s.snapshot();
  sameJob.principles[0].alternative.job = 'wood';
  assert.throws(() => DecisionPrinciples.restore(sameJob, scope));
  s.observe(episode(1), context);
  s.observe(episode(2), context);
  for (const mutate of [state => { state.principles[0].evidence.pop(); },
    state => { state.window[0].resourceDelta = -1; }]) {
    const state = s.snapshot(); mutate(state);
    assert.throws(() => DecisionPrinciples.restore(state, scope));
  }
  assert.deepEqual(DecisionPrinciples.restore(s.snapshot(), scope).snapshot(), s.snapshot());
});

test('store cap retires on stasis instead of unbounded principle growth', () => {
  const s = seeded();
  for (let n = 2; n <= 32; n++) {
    assert.equal(s.add({job:`job:${n}`, rationale:'Bounded seed', evidence:episode(n, 0, 0,
      {principle:`principle:${n}`, job:`job:${n}`})}, context).status, 'added');
  }
  assert.equal(s.add({job:'extra', rationale:'Extra', evidence:episode(33, 0, 0,
    {principle:'principle:33', job:'extra'})}, context).status, 'full');
  for (let n = 33; n <= 34; n++) s.observe(episode(n), context);
  assert.equal(s.observe(episode(35), context).status, 'retired');
  assert.equal(s.snapshot().principles.length, 32);
});
