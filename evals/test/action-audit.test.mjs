import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { auditActions, auditMindTape } from '../replay/action-audit.mjs';
import { MindTape, readTape } from '../replay/mind.mjs';
import { initialMemory } from '../../minds/core/index.js';
import { body, start, done } from '../../minds/test-support/core-harness.js';

const action = (i, overrides = {}) => ({ kind: 'mc.place', body, correlation_id: String(i),
  payload: { x: i % 4, y: 64, z: 0, block: 'minecraft:stone' }, ...overrides });
const result = (i, status = 'rejected', code = 'blocked', evidence = code === 'placed' ? {
  changed: [{ pos: { x: i % 4, y: 64, z: 0 }, from: 'minecraft:air', to: 'minecraft:stone' }], held: null,
} : {}) => ({
  kind: 'mc.result', body, correlation_id: String(i), payload: { status, code, note: '', evidence },
});
const audit = (actions, results) => auditActions({ actions, results });

test('stuck fixture: 926 of 960 original actions on four cells; normal fixture passes', () => {
  const actions = Array.from({ length: 960 }, (_, i) => action(i));
  const results = actions.map((_, i) => i < 926 ? result(i) : result(i, 'done', 'placed'));
  const r = audit(actions, results.reverse());
  assert.deepEqual(r.counts, { blocked: 926, failed: 0, noop: 0, unknown: 0, done: 34 });
  assert.equal(r.denominators.actions, 960);
  assert.equal(r.blockedFraction, 926 / 960);
  assert.equal(r.stuck, true);
  assert.equal(r.distinctTargetedCells, 4);
  assert.equal(r.actionsWithTargetCell, 960);
  assert.equal(audit(actions, actions.map((_, i) => result(i, 'done', 'placed'))).stuck, false);
});

test('strictly above 50%, not at threshold; unknowns stay in the denominator', () => {
  const actions = [action(0), action(1)];
  const r = audit(actions, [result(0)]);
  assert.equal(r.stuck, false);
  assert.equal(r.blockedFraction, 0.5);
  assert.deepEqual(r.denominators, { actions: 2, matchedReceipts: 1, knownOutcomes: 1 });
  assert.equal(r.counts.unknown, 1);
  assert.equal(r.counts.noop, 0);
});

test('duplicates cannot inflate the denominator or blocked count; conflicts become unknown', () => {
  const a = action(1), r = result(1);
  const report = audit([a, structuredClone(a)], [r, structuredClone(r)]);
  assert.equal(report.denominators.actions, 1);
  assert.equal(report.counts.blocked, 1);
  assert.equal(report.diagnostics.duplicateActions, 1);
  assert.equal(report.diagnostics.duplicateResults, 1);
  assert.equal(audit([a], [r, result(1, 'done', 'placed')]).counts.unknown, 1);
  assert.equal(audit([a, action(1, { payload: { x: 99, y: 64, z: 0 } })], [r]).counts.unknown, 1);
});

test('ID and body joins only; orphan receipts cannot supply an outcome', () => {
  const r = audit([action(1), action(2, { body: 'other' })], [result(2), result(9)]);
  assert.equal(r.counts.unknown, 2);
  assert.equal(r.diagnostics.unmatchedResults, 2);
  assert.equal(r.diagnostics.missingReceipts, 2);
  assert.equal(audit([action(1, { correlation_id: undefined })], [result(1)]).counts.unknown, 1);
});

test('malformed or absent outcome is unknown, never noop or success', () => {
  for (const payload of [null, {}, { status: 'noop' }, { status: 'done', code: 'blocked', note: '', evidence: {} },
    { status: 'failed', code: 'invented', note: '', evidence: {} },
    { status: 'done', code: 'placed', note: '', evidence: null },
    { status: 'done', code: 'queried', note: '', evidence: {} }]) {
    assert.equal(audit([action(1)], [{ ...result(1), payload }]).counts.unknown, 1);
  }
  const r = audit([action(1)], [null, { kind: 'mc.result', payload: {} }]);
  assert.equal(r.diagnostics.malformedResults, 2);
  assert.equal(r.counts.unknown, 1);
});

test('receipt-bound failed, blocked, noop and done buckets are mutually exclusive', () => {
  const actions = [action(0), action(1), action(2), action(3), action(4, { kind: 'mc.fill_area' })];
  const r = audit(actions, [result(0, 'failed', 'no_path'), result(1, 'failed', 'interrupted'),
    result(2, 'rejected', 'already_satisfied'), result(3, 'done', 'placed'),
    result(4, 'done', 'area_filled', { changed: [], skipped: [], completed: 0 })]);
  assert.deepEqual(r.counts, { blocked: 1, failed: 1, noop: 2, done: 1, unknown: 0 });
  for (const changed of [-1, '0', null, []]) {
    assert.equal(audit([actions[4]], [result(4, 'done', 'area_filled', { changed })]).counts.unknown, 1);
  }
  // A query/stop/done without mutation evidence is NOT assumed to be wasted.
  assert.equal(audit([action(0, { kind: 'mc.query' })], [result(0, 'done', 'queried')]).counts.noop, 0);
});

test('explicit collect and legacy interact zero work are noop; wrapped bindings fail closed', () => {
  assert.equal(audit([action(0, { kind: 'mc.collect' })],
    [result(0, 'done', 'collected', { changed: [], skipped: [], completed: 0 })]).counts.noop, 1);
  assert.equal(audit([action(0, { kind: 'mc.interact' })],
    [result(0, 'done', 'interacted', { pos: { x: 0, y: 64, z: 0 }, open: true, changed: 0 })]).counts.noop, 1);
  assert.throws(() => auditMindTape({ header: { mind: 'product-roof' }, steps: [{
    actions: [action(0)], event: { kind: 'roof.input', payload: { kind: 'roof.receipt', payload: result(0) } },
  }] }), /unsupported audit binding/);
});

test('cell coverage uses explicit original XYZ, floors positions, never receipts or regions', () => {
  const r = audit([action(0, { payload: { x: -0.2, y: 64, z: 0 } }),
    action(1, { payload: { x: -0.9, y: 64, z: 0 } }),
    action(2, { payload: { region: { min: { x: 1, y: 1, z: 1 } } } }),
    action(3, { payload: { x: '1', y: 64, z: 0 } })], []);
  assert.equal(r.distinctTargetedCells, 1);
  assert.equal(r.actionsWithTargetCell, 2);
});

test('empty denominator is unmeasured, not a zero-rate success', () => {
  const r = audit([{ kind: 'llm.complete' }, { kind: 'job.done' }], [result(1)]);
  assert.deepEqual(r.counts, { blocked: 0, failed: 0, noop: 0, unknown: 0, done: 0 });
  assert.equal(r.denominators.actions, 0);
  assert.equal(r.blockedFraction, null);
  assert.equal(r.stuck, false);
  assert.equal(r.distinctTargetedCells, 0);
});

test('sealed original mind tape and CLI audit offline; no replay or Paper claim', t => {
  const dir = mkdtempSync(join(tmpdir(), 'action-audit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private.jsonl');
  const tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
  const out = tape.advance(start());
  tape.advance(done(out.memory.inFlight));
  tape.finish();
  const r = auditMindTape(readTape(path));
  assert.equal(r.denominators.actions, 2); // Second emitted action has no receipt yet.
  assert.equal(r.counts.done, 1);
  assert.equal(r.counts.unknown, 1);
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../replay/action-audit.mjs', import.meta.url)), path], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), r);
  writeFileSync(path, 'secret malformed input');
  const invalid = spawnSync(process.execPath, [fileURLToPath(new URL('../replay/action-audit.mjs', import.meta.url)), path], { encoding: 'utf8' });
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
  assert.ok(!invalid.stderr.includes(path) && !invalid.stderr.includes('secret'));
});
