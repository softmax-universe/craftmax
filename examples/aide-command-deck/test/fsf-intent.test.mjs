import test from 'node:test';
import assert from 'node:assert/strict';
import { createFsfIntentProjection } from '../fsf-intent.mjs';

const routerSource = `surface:${'a'.repeat(64)}`;
const missionSource = `coglet:${'b'.repeat(64)}`;
const correlation = 'c'.repeat(32);
const config = { routerSource, missionSource };
const focus = (mission = 'build-1', intent = 'Build a tower') => ({ mission, intent, audience: 'user' });
const report = (mission = 'build-1', status = 'working', done = 2) => ({
  mission, intent: 'internal task_update /data/private', status,
  progress: { done, total: 10, unit: 'blocks', phase: 'placing' }, question: null,
});
const event = (kind, payload, seq = 1) => ({
  source: kind === 'face.focus' ? routerSource : missionSource,
  kind, seq, logical_time: seq, correlation_id: correlation, payload,
});
const start = () => {
  const p = createFsfIntentProjection(config);
  assert.equal(p.accept(event('face.focus', focus())), true);
  return p;
};

test('native FSF-3 reports project one user mission into native Deck inspectors, not v4 tasks', () => {
  const p = start();
  assert.equal(p.accept(event('intent.report', report())), true);
  const view = p.snapshot();
  assert.deepEqual(view, {
    presence:{mood:'working',label:'Working on your plan…',detail:'',milestoneText:null},
    strip: 'Fast: ready | Slow: working | Factory: idle',
    inspectors: [
      { id: 'fast', title: 'Fast', status: 'ready' },
      { id: 'slow', title: 'Slow', status: 'working', intent: 'Build a tower',
        progress: { done: 2, total: 10, unit: 'blocks', phase: 'placing' } },
      { id: 'factory', title: 'Factory', status: 'idle' },
    ], chat: null,
  });
  assert.equal('tasks' in view, false);
  assert.equal('builder' in view, false);
  assert.equal(JSON.stringify(view).includes('task_update'), false);
  // Neither caller-owned input nor returned views can mutate retained counters.
  view.inspectors[1].progress.done = 999;
  assert.equal(p.snapshot().inspectors[1].progress.done, 2);
});

test('requires pinned sources, valid envelopes, user focus and matching mission; no inferred focus', () => {
  const p = createFsfIntentProjection(config);
  const idle = p.snapshot();
  assert.equal(p.accept(event('intent.report', report())), false);
  assert.deepEqual(p.snapshot(), idle);
  for (const bad of [
    { ...event('face.focus', focus()), source: missionSource },
    event('face.focus', { ...focus(), audience: 'background' }),
    event('face.focus', { ...focus(), intent: 'mc.build /private' }),
    event('face.focus', { ...focus(), extra: true }),
    { ...event('face.focus', focus()), seq: 0 },
    { ...event('face.focus', focus()), seq: 1.5 },
    { ...event('face.focus', focus()), logical_time: -1 },
    { ...event('face.focus', focus()), correlation_id: 'not-an-id' },
  ]) assert.equal(createFsfIntentProjection(config).accept(bad), false);
  assert.equal(p.accept(event('face.focus', focus())), true);
  assert.equal(p.accept(event('intent.report', report('other'), 2)), false);
  assert.equal(p.accept({ ...event('intent.report', report(), 3), source: routerSource }), false);
  assert.equal(p.accept(event('feature.update', { state: 'building' }, 4)), false);
  assert.equal(p.snapshot().inspectors[1].status, 'idle');
  assert.equal(p.snapshot().inspectors[2].status, 'idle');
});

test('source sequences are independent; duplicates, stale and invalid high-sequence payloads never replay', () => {
  const p = start();
  assert.equal(p.accept(event('intent.report', report(), 3)), true);
  assert.equal(p.accept(event('intent.report', report('build-1', 'working', 9), 3)), false);
  assert.equal(p.accept(event('intent.report', report('build-1', 'working', 8), 2)), false);
  assert.equal(p.accept(event('intent.report', { ...report(), status: 'bogus' }, 10)), false);
  assert.equal(p.accept(event('intent.report', report('build-1', 'working', 9), 9)), false);
  assert.equal(p.snapshot().inspectors[1].progress.done, 2);
  assert.equal(p.accept(event('face.focus', focus('new', 'Follow the owner'), 2)), true);
  assert.equal(p.snapshot().inspectors[1].progress, null);
  assert.equal(p.accept(event('intent.report', report(), 11)), false);
  assert.equal(p.accept(event('intent.report', report('new'), 12)), true);
});

test('done/failed missions cannot revive or receive further updates; a genuinely new mission can run', () => {
  for (const status of ['done', 'failed']) {
    const p = start();
    assert.equal(p.accept(event('intent.report', report('build-1', status), 1)), true);
    const terminal = p.snapshot();
    for (const next of ['working', 'needs_help', 'done', 'failed']) {
      assert.equal(p.accept(event('intent.report', report('build-1', next), 2)), false);
    }
    assert.equal(p.accept(event('face.focus', focus(), 2)), false);
    assert.equal(p.accept(event('face.focus', focus('build-1', 'Another task'), 3)), false);
    assert.deepEqual(p.snapshot(), terminal);
    assert.equal(p.accept(event('face.focus', focus('build-2', 'Build another tower'), 4)), true);
    assert.equal(p.accept(event('intent.report', report('build-2'), 3)), true);
    assert.equal(p.accept(event('face.focus', focus(), 5)), false);
    assert.equal(p.snapshot().inspectors[1].intent, 'Build another tower');
  }
});

test('needs_help may reconcile; status/questions are data, never fabricated chat or execution', () => {
  const p = start();
  assert.equal(p.accept(event('intent.report', { ...report('build-1', 'needs_help'),
    question: 'Please reconcile the interrupted mission.' })), true);
  assert.equal(p.snapshot().inspectors[1].status, 'needs_help');
  assert.equal(p.snapshot().chat, null);
  assert.equal(p.accept(event('intent.report', report(), 2)), true);
  assert.equal(p.snapshot().inspectors[1].status, 'working');
  assert.equal(p.snapshot().inspectors[2].status, 'idle');
});

test('closed report/progress shape and bounded safe integers fail closed without corrupting the view', () => {
  for (const bad of [
    { ...report(), status: 'running' }, { ...report(), task: 'terminal' },
    { ...report(), mission: '' }, { ...report(), intent: 'x'.repeat(4097) },
    { ...report(), question: 1 }, { ...report(), question: 'x'.repeat(4097) },
    ...[-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 11].map(done => ({
      ...report(), progress: { ...report().progress, done },
    })),
    { ...report(), progress: { ...report().progress, total: -1 } },
    { ...report(), progress: { ...report().progress, phase: 'x'.repeat(129) } },
    { ...report(), progress: { ...report().progress, unknown: true } },
  ]) {
    const p = start(), before = p.snapshot();
    assert.equal(p.accept(event('intent.report', bad)), false);
    assert.deepEqual(p.snapshot(), before);
  }
  const p = start();
  assert.equal(p.accept(event('intent.report', { ...report(),
    progress: { done: 0, total: 0, unit: 'mc.place', phase: '/data/private' } })), true);
  assert.deepEqual(p.snapshot().inspectors[1].progress,
    { done: 0, total: 0, unit: 'items', phase: 'working' });
});

test('configuration is exact, focus ledger is bounded, close clears and permanently fences late reports', () => {
  for (const bad of [{}, { ...config, missionSource: routerSource }, { ...config, routerSource: 'router' }]) {
    assert.throws(() => createFsfIntentProjection(bad), /configuration/);
  }
  const p = createFsfIntentProjection(config);
  for (let i = 1; i <= 128; i++) assert.equal(p.accept(event('face.focus', focus(`m${i}`), i)), true);
  assert.equal(p.accept(event('intent.report', report('m128'), 1)), true);
  assert.equal(p.accept(event('face.focus', focus('overflow'), 129)), false);
  assert.deepEqual(p.snapshot(), createFsfIntentProjection(config).snapshot());
  assert.equal(p.accept(event('intent.report', report('m128'), 2)), false);
  assert.equal(p.accept(event('face.focus', focus('m128'), 130)), false);
  assert.equal(p.accept(event('face.focus', focus('m1'), 131)), false);
  assert.equal(p.snapshot().inspectors[1].progress, null);
  p.close();
  const idle = createFsfIntentProjection(config).snapshot();
  assert.deepEqual(p.snapshot(), idle);
  assert.equal(p.accept(event('intent.report', report('m128'), 1000)), false);
  assert.equal(p.accept(event('face.focus', focus('new'), 1000)), false);
  p.close();
});
