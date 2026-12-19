import test from 'node:test';
import assert from 'node:assert/strict';
import {createTickHealth, reduceTickHealth, tickHealthFor, MAX_SERVERS} from './tick-health.mjs';

const sample = (state, at, mspt = 70, server = 'a', extra = {}, now = at) =>
  reduceTickHealth(state, {now, observation: {server, trusted: true, at, tps: 12, mspt, ...extra}});
const view = (s, server = 'a') => tickHealthFor(s, server);
function sustained(state, end = 120_000, server = 'a') {
  for (let at = 0; at <= end; at += 5_000) state = sample(state, at, 70, server);
  return state;
}

test('strict MSPT threshold, exact two minute threshold, no clock-only promotion', () => {
  let s = sample(createTickHealth(['a']), 0, 50);
  assert.equal(view(s).status, 'healthy');
  s = sustained(s, 115_000);
  // Duplicate at=0 was not evidence: high window starts at=5000.
  assert.equal(s.servers[0].highSince, 5_000);
  s = sample(s, 124_999, 50.00001);
  assert.equal(view(s).status, 'pending');
  s = reduceTickHealth(s, {now: 125_000});
  assert.equal(view(s).status, 'pending');
  s = sample(s, 125_000, 50.00001);
  assert.deepEqual(view(s), {status: 'lagging', serverLagging: true, suppressHelperSlow: true});
});

test('two servers isolate lag, helper suppression, invalidation and recovery', () => {
  let s = createTickHealth(['a', 'b']);
  for (let at = 0; at <= 120_000; at += 5_000) {
    s = sample(s, at, 51, 'a');
    s = sample(s, at, 50, 'b');
  }
  assert.equal(view(s, 'a').suppressHelperSlow, true);
  assert.deepEqual(view(s, 'b'), {status: 'healthy', serverLagging: false, suppressHelperSlow: false});
  s = sample(s, 120_001, NaN, 'b');
  assert.equal(view(s, 'a').serverLagging, true);
  assert.equal(view(s, 'b').status, 'unknown');
  s = sample(s, 120_002, 50, 'a');
  assert.equal(view(s, 'a').status, 'healthy');
  assert.equal(view(s, 'a').suppressHelperSlow, false);
  s = sample(s, 120_003, 51, 'a');
  assert.equal(view(s, 'a').status, 'pending');
  assert.equal(s.servers[0].highSince, 120_003);
});

test('freshness is exclusive at deadline; stale lag clears without inventing health', () => {
  let s = sustained(createTickHealth(['a']));
  s = reduceTickHealth(s, {now: 134_999});
  assert.equal(view(s).serverLagging, true);
  s = reduceTickHealth(s, {now: 135_000});
  assert.equal(view(s).status, 'unknown');
  assert.equal(view(s).suppressHelperSlow, false);
  assert.equal(s.servers[0].mspt, null);
  s = sample(s, 135_000);
  assert.equal(view(s).status, 'pending');
  assert.equal(s.servers[0].highSince, 135_000);
});

test('a gap at freshness boundary restarts rather than bridging missing time', () => {
  let s = sustained(createTickHealth(['a']), 110_000);
  s = sample(s, 125_000);
  assert.equal(view(s).status, 'pending');
  assert.equal(s.servers[0].highSince, 125_000);
  // A single stale sample is not two minutes of lag, regardless of MSPT.
  s = sample(s, 125_001, 999, 'a', {}, 140_001);
  assert.equal(view(s).status, 'unknown');
});

test('unknown/untrusted/invalid readings break evidence, never count healthy or lagging', () => {
  for (const extra of [
    {trusted: false}, {trusted: undefined}, {tps: null}, {tps: -1}, {tps: 21},
    {tps: Infinity}, {tps: '12'}, {mspt: null}, {mspt: NaN}, {mspt: Infinity},
    {mspt: -1}, {mspt: '70'}, {at: null}, {at: -1}, {at: 120_002}, {at: 1.5},
  ]) {
    let s = sustained(createTickHealth(['a']));
    s = sample(s, 120_001, 70, 'a', extra);
    assert.equal(view(s).status, 'unknown', JSON.stringify(extra));
    s = sample(s, 120_003);
    assert.equal(view(s).status, 'pending');
    assert.equal(s.servers[0].highSince, 120_003);
  }
});

test('out of order/duplicate observations cannot recover, extend, or resurrect evidence', () => {
  let s = sustained(createTickHealth(['a']));
  s = sample(s, 119_999, 1, 'a', {}, 120_001);
  assert.equal(view(s).status, 'lagging');
  s = sample(s, 120_000, 1, 'a', {}, 120_002);
  assert.equal(view(s).status, 'lagging');
  s = reduceTickHealth(s, {now: 135_000});
  s = sample(s, 120_000, 70, 'a', {}, 135_000);
  assert.equal(view(s).status, 'unknown');
  assert.equal(s.servers[0].lastAt, 120_000);
});

test('invalid observation barriers prevent delayed healthy/lagging resurrection', () => {
  for (const extra of [{mspt: NaN}, {trusted: false}, {at: null}, {at: 999_999}]) {
    for (const delayedMspt of [0, 70]) {
      let s = sample(createTickHealth(['a']), 0);
      s = sample(s, 10_000, 70, 'a', extra);
      assert.equal(s.servers[0].lastAt, 10_000);
      s = sample(s, 5_000, delayedMspt, 'a', {}, 10_001);
      assert.equal(view(s).status, 'unknown');
      for (let at = 15_000; at <= 125_000; at += 10_000) s = sample(s, at);
      assert.equal(view(s).status, 'pending');
      assert.equal(s.servers[0].highSince, 15_000);
      s = sample(s, 135_000);
      assert.equal(view(s).status, 'lagging');
    }
  }
});

test('explicit clock rejects rollback/non-finite time and never consults wall clock', () => {
  const s = sample(createTickHealth(['a']), 100, 0);
  for (const now of [99, NaN, Infinity, -1, '100', 100.1, undefined]) {
    assert.throws(() => reduceTickHealth(s, {now}), RangeError);
  }
  assert.equal(view(reduceTickHealth(s, {now: 100})).status, 'healthy');
  // TPS alone does not infer lag.
  assert.equal(view(sample(s, 101, 0, 'a', {tps: 0})).status, 'healthy');
});

test('bounded fixed scope, immutable inputs, JSON round trips, arbitrary server IDs', () => {
  const initial = createTickHealth(['__proto__', 'constructor']);
  const before = JSON.stringify(initial);
  const next = sample(initial, 0, 70, '__proto__');
  assert.equal(JSON.stringify(initial), before);
  assert.deepEqual(next, sample(JSON.parse(before), 0, 70, '__proto__'));
  let s = next;
  for (let i = 1; i <= 1000; i++) s = sample(s, i, 70, `unconfigured-${i}`);
  assert.equal(s.servers.length, 2);
  assert.equal(view(s, 'missing').status, 'unknown');
  assert.equal(s.servers[0].lastAt, 0);
  assert.equal(view(s, 'constructor').status, 'unknown');
  for (const ids of [['a', 'a'], [''], ['x'.repeat(129)], [null], Array(MAX_SERVERS + 1).fill('x')]) {
    assert.throws(() => createTickHealth(ids), TypeError);
  }
  for (const staleAfterMs of [0, -1, 120_001, NaN, 1.1]) {
    assert.throws(() => createTickHealth(['a'], {staleAfterMs}), TypeError);
  }
});
