import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {comparePaired, MAX_TIME_BUDGET_MS} from './paired.mjs';

// Real file bytes, not invented digests. These are offline collector fixtures,
// not Paper evidence. Standard raw SHA-256 matches existing replay envelopes.
function fixture(t, second = 'world\n') {
  const dir = mkdtempSync(join(tmpdir(), 'colympics-paired-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const hashes = ['world\n', second].map((bytes, i) => {
    const path = join(dir, `${i}.snapshot`);
    writeFileSync(path, bytes);
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  });
  const bindings = ['left', 'right'].map(side => ({eventId:'cargo', actorId:`actor-${side}`, policyId:`policy-${side}`, runId:`run-${side}`}));
  return {eventId:'cargo', timeBudgetMs:600_000, bindings, arms:bindings.map((b, i) => ({
    binding:{...b}, start:{binding:{...b}, sha256:hashes[i]}, status:'completed', elapsedMs:500,
    evidence:{source:'trusted-world', binding:{...b}, outcome:i ? 'fail' : 'pass', observedAtMs:499}, error:null,
  }))};
}
const refused = input => {
  const out = comparePaired(input);
  assert.equal(out.status, 'refused');
  assert.equal(out.comparison, null);
  return out;
};

test('byte-different starting snapshot files refuse comparison and preserve arms', t => {
  const input = fixture(t, 'world\r\n');
  assert.notEqual(input.arms[0].start.sha256, input.arms[1].start.sha256);
  const out = refused(input);
  assert.ok(out.errors.includes('starting-world-mismatch'));
  assert.deepEqual(out.arms.map(a => a.raw), input.arms);
});

test('matching file hashes give deterministic per-event win/loss/tie, without mutation', t => {
  const input = fixture(t), before = structuredClone(input);
  const out = comparePaired(input);
  assert.equal(out.status, 'compared');
  assert.equal(out.eventId, 'cargo');
  assert.deepEqual(out.comparison, {left:'win', right:'loss'});
  assert.deepEqual(comparePaired(input), out);
  assert.deepEqual(input, before);
  out.arms[0].raw.binding.actorId = 'changed';
  assert.deepEqual(input, before);
  input.arms.reverse(); input.bindings.reverse();
  assert.deepEqual(comparePaired(input).comparison, {left:'loss', right:'win'});
  for (const outcome of ['pass', 'fail']) {
    input.arms.forEach(a => { a.evidence.outcome = outcome; });
    assert.deepEqual(comparePaired(input).comparison, {left:'tie', right:'tie'});
    assert.deepEqual(comparePaired(input).arms.map(a => a.outcome), [outcome, outcome]);
  }
});

test('missing or mismatched actor/policy/run/event bindings fail closed at every boundary', t => {
  const base = fixture(t);
  for (const key of ['actorId', 'policyId', 'runId', 'eventId']) {
    for (const select of [v => v.bindings[0], v => v.arms[0].binding, v => v.arms[0].start.binding, v => v.arms[0].evidence.binding]) {
      for (const missing of [true, false]) {
        const input = structuredClone(base), target = select(input);
        if (missing) delete target[key]; else target[key] = 'foreign';
        refused(input);
      }
    }
  }
  const sameRun = structuredClone(base);
  sameRun.bindings[1].runId = sameRun.bindings[0].runId;
  refused(sameRun);
});

test('missing, malformed or self-reported evidence never becomes success', t => {
  const base = fixture(t);
  for (const change of [
    a => { a.evidence = null; }, a => { delete a.evidence; },
    a => { a.evidence.source = 'agent'; }, a => { a.evidence.outcome = true; },
    a => { a.start = null; }, a => { delete a.start; },
    a => { a.start.sha256 = ''; }, a => { a.start.sha256 = 'a'.repeat(63); },
    a => { a.start.sha256 = 'A'.repeat(64); }, a => { a.evidence.reply = 'done'; },
  ]) {
    const input = structuredClone(base); change(input.arms[0]); refused(input);
  }
});

test('skipped, missing, failed and unknown outcomes retain failed prefixes, never pass/tie', t => {
  for (const change of [
    a => { a.status = 'failed'; a.error = 'collector disconnected'; },
    a => { a.status = 'skipped'; }, a => { delete a.status; },
    a => { a.evidence.outcome = 'unknown'; }, a => { delete a.evidence.outcome; },
    a => { a.error = 'late failure'; },
  ]) {
    const input = fixture(t); change(input.arms[0]);
    const out = refused(input);
    assert.equal(out.arms[0].outcome, 'unknown');
    assert.deepEqual(out.arms[0].raw, input.arms[0]);
    assert.equal(out.arms[1].outcome, 'fail');
  }
  const input = fixture(t); input.arms.pop(); refused(input);
});

test('time bounds reject violations, malformed clocks and unbounded budgets', t => {
  const base = fixture(t);
  for (const timeBudgetMs of [0, -1, 1.5, MAX_TIME_BUDGET_MS + 1, null, '600000']) refused({...base, timeBudgetMs});
  for (const elapsedMs of [-1, 1.5, 600001, null, '500']) {
    const input = structuredClone(base); input.arms[0].elapsedMs = elapsedMs; refused(input);
  }
  for (const observedAtMs of [-1, 1.5, 501, 600001, null]) {
    const input = structuredClone(base); input.arms[0].evidence.observedAtMs = observedAtMs; refused(input);
  }
  base.arms.forEach(a => { a.elapsedMs = MAX_TIME_BUDGET_MS; a.evidence.observedAtMs = MAX_TIME_BUDGET_MS; });
  assert.equal(comparePaired(base).status, 'compared');
});

test('bounded strict JSON refuses malformed data without invoking getters', t => {
  let called = false;
  const getter = {}; Object.defineProperty(getter, 'arms', {enumerable:true, get() { called = true; throw Error('executed'); }});
  const cycle = {}; cycle.self = cycle;
  const symbol = {[Symbol('hidden')]:true};
  for (const input of [null, 1, [], getter, cycle, symbol, new Date(), {v:NaN}, {v:Infinity}, {v:-0}, {v:undefined}, {v:new Array(3)}, {v:'x'.repeat(262145)}, {v:Array(10001).fill(0)}]) refused(input);
  assert.equal(called, false);
  const input = fixture(t); input.arms = [input.arms[0], input.arms[1], input.arms[0]]; refused(input);
});
