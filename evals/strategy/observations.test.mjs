import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DecisionPrinciples} from '../../minds/strategy/principles.js';
import {milestoneEpisode, TrustedMilestones} from './test/observations.mjs';

const scope = {owner:'alice', world:'overworld', body:'pip'};
const context = (milestone, extra = {}) => ({...scope, enabled:true, ownerOnline:true,
  stopped:false, actor:'alice', job:'wood', principle:'principle:1', milestone, ...extra});
const snap = (milestone, n = 100, goal = 0, extra = {}) => ({...scope,
  job:'wood', principle:'principle:1', actor:'alice', delegationEpoch:null, trusted:true,
  milestone, day:Math.floor(milestone / 2), resources:[
    {kind:'inventory', container:'pip', item:'oak_log', count:n},
    {kind:'stall', container:'wood_stall', item:'oak_log', count:10}],
  goal:{id:'logs_delivered', count:goal}, ...extra});
function setup(alternative = {job:'iron_shield', rationale:'Explicit host choice'}) {
  const store = new DecisionPrinciples({owner:scope.owner, world:scope.world}, {resourceFloor:0, goalFloor:0});
  const seed = milestoneEpisode(scope, snap(0), snap(1), context(1));
  assert.equal(seed.status, 'known');
  assert.equal(store.add({job:'wood', rationale:'Host fixture seed', alternative,
    evidence:seed.episode}, context(1)).status, 'added');
  return new TrustedMilestones(scope, store, snap(1));
}
const unchanged = (bridge, run, expected) => {
  const before = bridge.snapshot();
  assert.equal(run().status, expected);
  assert.deepEqual(bridge.snapshot(), before);
};

test('exact signed inventory plus stall deltas, measured goals, and semantic ordering', () => {
  const before = snap(1, 20, 7), after = snap(2, 13, 4);
  after.resources[1].count = 12;
  after.resources.reverse();
  const r = milestoneEpisode(scope, before, after, context(2));
  assert.deepEqual(r, {status:'known', episode:{id:'milestone:2', cycle:2, day:1,
    principle:'principle:1', job:'wood', resourceDelta:-5, goalDelta:-3}});
  assert.equal(milestoneEpisode(scope, snap(1), snap(2), context(2)).episode.resourceDelta, 0);
});

test('depletion revises only to the supplied alternative; no alternative retires', () => {
  for (const alternative of [{job:'iron_shield', rationale:'Explicit defense choice'}, null]) {
    const bridge = setup(alternative);
    let before = snap(1), result;
    for (const [milestone, n] of [[2, 99], [3, 97], [4, 94]]) {
      const after = snap(milestone, n);
      result = bridge.observe(before, after, context(milestone));
      before = after;
    }
    assert.equal(result.status, alternative ? 'revised' : 'retired');
    assert.deepEqual(result.evidence.map(e => e.resourceDelta), [-1, -2, -3]);
    assert.equal(bridge.recommend({...context(4), allowedJobs:['wood', 'iron_shield']})?.job,
      alternative ? 'iron_shield' : undefined);
    assert.equal(bridge.snapshot().store.principles.length, alternative ? 2 : 1);
  }
});

test('generic positive progress tolerance cannot be used for integer measurement fixtures', () => {
  const store = new DecisionPrinciples({owner:'alice', world:'overworld'});
  store.add({job:'wood', rationale:'Host seed',
    evidence:milestoneEpisode(scope, snap(0), snap(1), context(1)).episode}, context(1));
  assert.throws(() => new TrustedMilestones(scope, store, snap(1)), /zero progress floors/);
  const checkpoint = setup().snapshot();
  checkpoint.store.config.goalFloor = 1;
  assert.throws(() => TrustedMilestones.restore(checkpoint, scope), /zero progress floors/);
});

test('healthy resource or goal progress never revises', () => {
  for (const mode of ['resource', 'goal']) {
    const bridge = setup();
    let before = snap(1);
    for (let i = 2; i <= 7; i++) {
      const after = snap(i, mode === 'resource' ? 100 + (i - 1) : 100,
        mode === 'goal' ? (i - 1) : 0);
      assert.equal(bridge.observe(before, after, context(i)).status, 'observed');
      before = after;
    }
    assert.equal(bridge.snapshot().store.principles[0].status, 'active');
  }
});

test('declining positive progress breaks the window before flat intervals', () => {
  for (const mode of ['resource', 'goal']) {
    const bridge = setup();
    let before = snap(1), value = 0;
    for (const [index, delta] of [2, 1, 0, 0, 0].entries()) {
      value += delta;
      const after = snap(index + 2, 100 + (mode === 'resource' ? value : 0),
        mode === 'goal' ? value : 0);
      const result = bridge.observe(before, after, context(index + 2));
      assert.equal(result.status, index === 4 ? 'revised' : 'observed');
      if (index < 2) {
        assert.equal(bridge.snapshot().store.window.length, 0);
        assert.equal(bridge.snapshot().store.principles[0].evidence.at(-1)[
          mode === 'resource' ? 'resourceDelta' : 'goalDelta'], delta);
      }
      before = after;
    }
  }
});

test('duplicates, backward, skipped and conflicting milestones never update', () => {
  const bridge = setup();
  assert.equal(bridge.observe(snap(1), snap(2, 99), context(2)).status, 'observed');
  unchanged(bridge, () => bridge.observe(snap(1), snap(2, 99), context(2)), 'stale');
  unchanged(bridge, () => bridge.observe(snap(0), snap(1), context(1)), 'stale');
  unchanged(bridge, () => bridge.observe(snap(2, 98), snap(3, 97), context(3)), 'unknown');
  unchanged(bridge, () => bridge.observe(snap(3), snap(4), context(4)), 'unknown');
  unchanged(bridge, () => bridge.observe(snap(2, 99), snap(4), context(4)), 'unknown');
  unchanged(bridge, () => bridge.observe(snap(2, 99), snap(3, 98, 0, {day:0}), context(3)), 'unknown');
});

test('foreign scope, job, principle, actor, stale current context and delegation changes refuse', () => {
  const bridge = setup();
  for (const [key, value] of Object.entries({owner:'bob', world:'nether', body:'dot',
    job:'mine', principle:'principle:2', actor:'bob', delegationEpoch:'epoch2'})) {
    unchanged(bridge, () => bridge.observe(snap(1), snap(2, 99, 0, {[key]:value}), context(2)), 'refused');
    unchanged(bridge, () => bridge.observe(snap(1, 100, 0, {[key]:value}),
      snap(2, 99, 0, {[key]:value}), context(2)), 'refused');
  }
  unchanged(bridge, () => bridge.observe(snap(1), snap(2), context(3)), 'refused');
  for (const extra of [{stopped:true}, {ownerOnline:false}, {enabled:false}, {body:'dot'}]) {
    unchanged(bridge, () => bridge.observe(snap(1), snap(2), context(2, extra)), 'refused');
    assert.equal(bridge.recommend({...context(2, extra), allowedJobs:['wood']}), null);
  }
});

test('delegate requires current matching epoch; changing even valid delegation cannot span a pair', () => {
  const delegated = {actor:'bob', delegationEpoch:'e1'};
  const c = context(1, {...delegated, delegation:{enabled:true, epoch:'e1', delegates:['bob'], dataClass:'adult'}});
  const before = snap(0, 100, 0, delegated), baseline = snap(1, 100, 0, delegated);
  const store = new DecisionPrinciples({owner:'alice', world:'overworld'}, {resourceFloor:0, goalFloor:0});
  store.add({job:'wood', rationale:'Explicit delegated seed',
    evidence:milestoneEpisode(scope, before, baseline, c).episode}, c);
  const bridge = new TrustedMilestones(scope, store, baseline);
  const after = snap(2, 99, 0, delegated);
  unchanged(bridge, () => bridge.observe(baseline, after, {...c, milestone:2, delegationEpoch:'e2'}), 'refused');
  unchanged(bridge, () => bridge.observe(baseline, snap(2, 99, 0, {actor:'bob', delegationEpoch:'e2'}),
    {...c, milestone:2, delegationEpoch:'e2', delegation:{...c.delegation, epoch:'e2'}}), 'refused');
  unchanged(bridge, () => bridge.observe(baseline, after, {...c, milestone:2, delegation:{...c.delegation, delegates:[]}}), 'refused');
  assert.equal(bridge.observe(baseline, after, {...c, milestone:2}).status, 'observed');
});

test('missing/conflicting/malformed/oversized measurements stay unknown, never zero', () => {
  const mutations = [
    s => { delete s.resources; }, s => { s.trusted = false; },
    s => { s.resources = []; }, s => { s.resources.pop(); },
    s => { s.resources.push({...s.resources[0]}); },
    s => { s.resources[0].item = 'birch_log'; },
    s => { s.goal.id = 'other'; }, s => { delete s.goal.count; },
    s => { s.goal.count = NaN; }, s => { s.milestone = 2.5; },
    s => { s.resources = Array.from({length:65}, (_, i) => ({...s.resources[0], container:`c${i}`})); },
    ...[-1, 0.5, '1', null, NaN, Infinity, 1e9 + 1, Number.MAX_SAFE_INTEGER].map(n => s => { s.resources[0].count = n; }),
    s => { s.resources[0].count = 1e9; }, // aggregate exceeds bound
    s => { s.goal.count = 1e9 + 1; }, s => { s.unexpected = 'prose'; }
  ];
  for (const mutate of mutations) {
    const bridge = setup(), after = snap(2);
    mutate(after);
    unchanged(bridge, () => bridge.observe(snap(1), after, context(2)), 'unknown');
  }
  const max = snap(2, 1e9 - 10, 1e9);
  assert.equal(milestoneEpisode(scope, snap(1, 0), max, context(2)).episode.resourceDelta, 1e9 - 10);
  assert.equal(milestoneEpisode(scope, null, snap(2), context(2)).status, 'unknown');
});

test('checkpoint reopen retains baseline/deltas and authority never survives restore', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'strategy-bridge-'));
  try {
    let bridge = setup();
    bridge.observe(snap(1), snap(2, 99), context(2));
    const saved = bridge.snapshot(), path = join(dir, 'checkpoint.json');
    await writeFile(path, JSON.stringify(saved));
    bridge = TrustedMilestones.restore(JSON.parse(await readFile(path, 'utf8')), scope);
    assert.deepEqual(bridge.snapshot(), saved);
    unchanged(bridge, () => bridge.observe(snap(2, 99), snap(3, 97), undefined), 'refused');
    unchanged(bridge, () => bridge.observe(snap(2, 100), snap(3, 97), context(3)), 'unknown');
    assert.equal(bridge.observe(snap(2, 99), snap(3, 97), context(3)).status, 'observed');
    assert.equal(bridge.observe(snap(3, 97), snap(4, 94), context(4)).status, 'revised');
    const terminal = bridge.snapshot();
    assert.deepEqual(TrustedMilestones.restore(terminal, scope).snapshot(), terminal);
    assert.throws(() => TrustedMilestones.restore(saved, {...scope, body:'dot'}), /Foreign/);
    const corrupt = structuredClone(saved); corrupt.baseline.resources[0].count = -1;
    assert.throws(() => TrustedMilestones.restore(corrupt, scope), /baseline/);
    saved.baseline.resources[0].count = 999;
    assert.notDeepEqual(bridge.snapshot(), saved);
  } finally { await rm(dir, {recursive:true, force:true}); }
});
