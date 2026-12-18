import test from 'node:test';
import assert from 'node:assert/strict';
import {LIMITS, parseWordingInput, wordingReport} from './wording-report.mjs';

// All rows in this file are synthetic accounting fixtures, not model evidence.
const hash = n => n.toString(16).padStart(64, '0');
const run = (runId, split = 'rotating', wordingSha256 = hash(1)) => ({runId, split, wordingSha256});
const input = (expectedRuns = [], outcomes = []) => ({schemaVersion: 1,
  evidenceKind: 'synthetic-fixture', expectedRuns, outcomes});
const invalid = value => assert.throws(() => wordingReport(value),
  {name: 'TypeError', message: 'Invalid Minecraft wording-report input'});

test('denominators include every expected run; distinct sets remain separate', () => {
  const report = wordingReport(input([
    run('a'), run('b'), run('c'), run('d', 'held-out', hash(2))
  ], [{runId: 'a', status: 'pass', score: 1}, {runId: 'b', status: 'fail', score: 0},
    {runId: 'd', status: 'pass', score: 0.9}]));
  assert.deepEqual(report.sets.rotating, {denominator: 3, wordingCount: 1,
    pass: 1, fail: 1, unknown: 1, missingOutcomes: 1, scoredOutcomes: 2,
    passRate: 1 / 3, coverage: 'unknown', result: 'fail'});
  assert.equal(report.sets['held-out'].denominator, 1);
  assert.equal(report.sets['held-out'].result, 'pass');
  for (const set of Object.values(report.sets)) {
    assert.equal(set.pass + set.fail + set.unknown, set.denominator);
  }
});

test('missing, null, unknown and score-only outcomes cannot pass', () => {
  const report = wordingReport(input(['a', 'b', 'c', 'd', 'e'].map(id => run(id)), [
    {runId: 'b'}, {runId: 'c', status: null}, {runId: 'd', status: 'unknown', score: 1},
    {runId: 'e', score: 1}
  ]));
  assert.equal(report.sets.rotating.denominator, 5);
  assert.equal(report.sets.rotating.unknown, 5);
  assert.equal(report.sets.rotating.missingOutcomes, 1);
  assert.equal(report.sets.rotating.passRate, 0);
  assert.equal(report.sets.rotating.result, 'unknown');
});

test('absent coverage stays unknown, not a vacuous pass or zero-score claim', () => {
  for (const fixture of [input(), input([run('a')], [{runId: 'a', status: 'pass'}])]) {
    const report = wordingReport(fixture);
    assert.deepEqual(report.sets['held-out'], {denominator: 0, wordingCount: 0,
      pass: 0, fail: 0, unknown: 0, missingOutcomes: 0, scoredOutcomes: 0,
      passRate: null, coverage: 'unknown', result: 'unknown'});
  }
});

test('wording leakage rejected across rotating (training exposure) and held-out', () => {
  invalid(input([run('a'), run('b', 'held-out')]));
  invalid(input([run('a', 'train')])); // no silent train alias
  assert.equal(wordingReport(input([run('a'), run('b')])).sets.rotating.wordingCount, 1);
});

test('duplicate expected IDs, duplicate outcomes and unbound outcomes rejected', () => {
  invalid(input([run('a'), run('a')]));
  invalid(input([run('a'), run('a', 'held-out', hash(2))]));
  invalid(input([run('a')], [{runId: 'a'}, {runId: 'a', status: 'pass'}]));
  invalid(input([], [{runId: 'a', status: 'pass'}]));
});

test('malformed hashes, IDs, records, enums and unexpected fields rejected', () => {
  for (const h of ['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64),
    'sha256:' + hash(1), null, 12]) invalid(input([run('a', 'rotating', h)]));
  for (const id of ['', 'a b', 'a\nb', 'a'.repeat(97), 2]) invalid(input([run(id)]));
  for (const value of [null, [], {}, {...input(), schemaVersion: 2},
    {...input(), evidenceKind: 'live-model'}, {...input(), prompt: 'private'},
    {...input(), expectedRuns: {}}, {...input(), outcomes: null}]) invalid(value);
  for (const row of [null, [], {...run('a'), prompt: 'private'},
    {runId: 'a', split: 'rotating'}]) invalid(input([row]));
  for (const row of [null, [], {runId: 'a', status: true}, {runId: 'a', status: 'PASS'},
    {runId: 'a', prompt: 'private'}]) invalid(input([run('a')], [row]));
});

test('numeric scores are normalized finite numbers, not implicit outcomes', () => {
  for (const score of [NaN, Infinity, -Infinity, -0.01, 1.01, '1', true, {}, []]) {
    invalid(input([run('a')], [{runId: 'a', status: 'pass', score}]));
  }
  for (const score of [0, 0.5, 1, null]) {
    const set = wordingReport(input([run('a')], [{runId: 'a', score}])).sets.rotating;
    assert.equal(set.unknown, 1);
    assert.equal(set.scoredOutcomes, score === null ? 0 : 1);
  }
  invalid(parseWordingInput('{"schemaVersion":1,"evidenceKind":"synthetic-fixture",'
    + '"expectedRuns":[{"runId":"a","wordingSha256":"' + hash(1)
    + '","split":"rotating"}],"outcomes":[{"runId":"a","score":1e999}]}'));
});

test('bounded arrays and serialized input; sparse/non-JSON objects rejected', () => {
  invalid(input(Array(LIMITS.runs + 1).fill(run('a'))));
  invalid(input([], Array(LIMITS.runs + 1).fill({runId: 'a'})));
  invalid(input(new Array(1)));
  const accessor = {...run('a')};
  Object.defineProperty(accessor, 'split', {get() { throw Error('must not invoke'); }, enumerable: true});
  invalid(input([accessor]));
  for (const field of ['expectedRuns', 'outcomes']) {
    let calls = 0;
    const rows = [];
    Object.defineProperty(rows, '0', {enumerable: true, get() {
      calls++;
      return field === 'expectedRuns' ? run('a') : {runId: 'a'};
    }});
    invalid({...input([run('a')]), [field]: rows});
    assert.equal(calls, 0, 'array accessors must not execute');
  }
  assert.throws(() => parseWordingInput(' '.repeat(LIMITS.bytes + 1)), TypeError);
  assert.throws(() => parseWordingInput('{'), TypeError);
  assert.throws(() => parseWordingInput({}), TypeError);
  const runs = Array.from({length: LIMITS.runs}, (_, i) => run('r' + i + 'x'.repeat(85)));
  invalid(input(runs, runs.map(r => ({runId: r.runId, status: 'unknown', score: null}))));
});

test('privacy: no free text or IDs/hashes echoed; validation errors are constant', () => {
  const fixture = input([run('PRIVATE-RUN-ID')], [{runId: 'PRIVATE-RUN-ID', status: 'pass'}]);
  const serialized = JSON.stringify(wordingReport(fixture));
  assert.ok(!serialized.includes('PRIVATE-RUN-ID'));
  assert.ok(!serialized.includes(hash(1)));
  invalid({...fixture, prompt: 'DO-NOT-ECHO-PRIVATE-TEXT'});
  invalid(input([run('a')], [{runId: 'a', error: 'DO-NOT-ECHO-PRIVATE-TEXT'}]));
});

test('deterministic order-independent output with no mutation', () => {
  const fixture = input([run('a'), run('b', 'held-out', hash(2)), run('c')], [
    {runId: 'a', status: 'pass'}, {runId: 'b', status: 'fail'}]);
  const original = structuredClone(fixture);
  const report = wordingReport(fixture);
  assert.deepEqual(fixture, original);
  const reversed = {...fixture, expectedRuns: [...fixture.expectedRuns].reverse(), outcomes: [...fixture.outcomes].reverse()};
  assert.equal(JSON.stringify(report), JSON.stringify(wordingReport(reversed)));
  assert.deepEqual(report, wordingReport(parseWordingInput(JSON.stringify(fixture))));
});
