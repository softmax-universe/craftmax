import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, symlinkSync,
  truncateSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { WireLog, privatePayload } from '../../connector/wire-log.mjs';
import { auditActionStalls, INVALID_INPUT, MAX_ROWS } from '../audits/action-stalls.mjs';
import { readActionStallLog, MAX_BYTES, MAX_ROW_BYTES } from '../audits/run.mjs';

const body = '00000000-0000-0000-0000-000000000001';
const otherBody = '00000000-0000-0000-0000-000000000002';
const ops = ['mc.dig', 'mc.place', 'mc.take', 'mc.store'];
const cli = fileURLToPath(new URL('../audits/run.mjs', import.meta.url));
const guard = fileURLToPath(new URL('../../minds/test-support/no-network.cjs', import.meta.url));
const id = n => `action-00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
function done(op) {
  return { status: 'done', code: { 'mc.dig': 'broken', 'mc.place': 'placed', 'mc.take': 'taken', 'mc.store': 'stored' }[op],
    note: '', evidence: ['mc.dig', 'mc.place'].includes(op) ? { changed: [], held: null }
      : { item: 'minecraft:stone', count: 1, held: null } };
}
const result = status => ({ status, code: { rejected: 'out_of_reach', failed: 'stuck', cancelled: 'stopped', timed_out: 'deadline' }[status], note: '', evidence: {} });
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'action-stall-'));
  t.after(() => rmSync(dir, { recursive: true, force: true })); return dir;
}
function fixture(t, statuses, { dir = directory(t), server = 'private-server-canary', helper = body, generation = 1 } = {}) {
  const path = join(dir, `wire-${readdirSync(dir).length}.ndjson`), log = new WireLog(path);
  for (let i = 0; i < statuses.length; i++) {
    const op = ops[i % ops.length];
    const request = log.wire({ server, generation, direction: 'to_adapter', message: {
      jsonrpc: '2.0', id: id(i), method: op, params: { body: helper, deadline: 10000,
        args: { x: i % 2, y: 64, z: 7, item: 'minecraft:stone', block: 'minecraft:stone', count: 1 } } } });
    if (statuses[i] !== 'missing') log.wire({ server, generation, direction: 'to_runtime', message: {
      jsonrpc: '2.0', id: id(i), result: statuses[i] === 'done' ? done(op) : result(statuses[i]) } }, request);
  }
  log.close(); return { path, rows: readActionStallLog(path), dir };
}
function resequence(rows) {
  const sequences = new Map();
  for (const row of rows) {
    const seq = (sequences.get(row.session) ?? 0) + 1; sequences.set(row.session, seq);
    row.seq = row.logical_time = seq; row.at = 1000 + seq; row.payload.cause_seq = null;
  }
  return rows;
}
function run(path, extra = []) {
  return spawnSync(process.execPath, ['--require', guard, cli, 'action-stalls', path, ...extra], {
    encoding: 'utf8', timeout: 10000, env: { ...process.env, NODE_OPTIONS: `--require=${guard}` } });
}
function assertSafeFailure(path, canaries = []) {
  const before = readFileSync(path), execution = run(path);
  assert.equal(execution.status, 2, execution.stderr);
  assert.equal(execution.stdout, ''); assert.equal(execution.stderr, INVALID_INPUT + '\n');
  for (const c of canaries) assert.ok(!execution.stderr.includes(c));
  assert.deepEqual(readFileSync(path), before);
}

for (const [name, statuses, bad, flagged] of [
  ['six of ten', ['rejected', 'failed', 'rejected', 'failed', 'rejected', 'failed', 'done', 'done', 'done', 'done'], 6, true],
  ['exactly half', [...Array(5).fill('rejected'), ...Array(5).fill('done')], 5, false],
  ['normal', Array(10).fill('done'), 0, false],
  ['empty', [], 0, false],
]) test(`API and actual guarded CLI: ${name}`, t => {
  const f = fixture(t, statuses), before = readFileSync(f.path);
  const report = auditActionStalls(f.rows), execution = run(f.path);
  assert.equal(execution.status, 0, execution.stderr); assert.equal(execution.stderr, '');
  assert.deepEqual(JSON.parse(execution.stdout), report);
  assert.equal(report.dispatched, statuses.length); assert.equal(report.flagged, flagged);
  assert.equal(report.outcomes.rejected + report.outcomes.failed, bad);
  assert.equal(report.observedBadFraction, statuses.length ? bad / statuses.length : null);
  assert.equal(report.complete, true); assert.equal(report.noOpCount, null);
  assert.equal(report.noOpReason, 'not_observable_from_wire_receipts');
  if (name === 'six of ten') {
    assert.equal(report.outcomes.rejected, 3); assert.equal(report.outcomes.failed, 3); assert.equal(report.outcomes.done, 4);
    assert.deepEqual(report.coordinateTargets, { known: 10, unknown: 0, distinct: 2, repeated: 8, maxDispatchesPerTarget: 5 });
  }
  assert.equal(run(f.path).stdout, execution.stdout);
  assert.deepEqual(readFileSync(f.path), before);
});

test('same ID is independent across session/server/generation/body; null-body roots join uniquely', t => {
  const original = fixture(t, ['done']).rows;
  const variants = [structuredClone(original)];
  for (const [field, value] of [['session', 'separate-session'], ['server', 'separate-server'], ['generation', 2], ['body', otherBody]]) {
    const rows = structuredClone(original);
    for (const r of rows) { r[field] = value; if (field === 'body' && r.direction === 'to_adapter') r.payload.message.params.body = value; }
    variants.push(rows);
  }
  const rows = resequence(variants.flat());
  // Explicit-body receipts disambiguate reused ID in the same endpoint.
  const report = auditActionStalls(rows);
  assert.equal(report.dispatched, 5); assert.equal(report.outcomes.done, 5);
  assert.equal(report.scopes.length, 5); assert.equal(report.coordinateTargets.distinct, 5);
  assert.equal(new Set(report.scopes.map(s => s.scopeDigest)).size, 5);
  assert.ok(report.scopes.every(s => /^[a-f0-9]{64}$/.test(s.scopeDigest)));
  const roots = resequence(structuredClone(original)); roots[1].body = null;
  assert.equal(auditActionStalls(roots).outcomes.done, 1);
  const ambiguous = structuredClone(rows);
  ambiguous[1].body = null;
  const summary = auditActionStalls(ambiguous);
  assert.equal(summary.outcomes.ambiguous, 2); assert.equal(summary.outcomes.done, 3); assert.equal(summary.complete, false);
});

test('all uncertain outcomes retain the denominator and never become success', t => {
  const source = fixture(t, ['done']).rows;
  const cases = {
    missing: rows => rows.slice(0, 1),
    ambiguous: rows => [...rows, structuredClone(rows[1])],
    invalid: rows => { rows[1].payload.message.result = { status: 'done', code: 'broken', note: '', evidence: {} }; return rows; },
    redacted: rows => { rows[1].payload.credential_redacted = true; return rows; },
    error: rows => { delete rows[1].payload.message.result; rows[1].payload.message.error = { code: -32602, message: privatePayload('private error') }; return rows; },
    cancelled: rows => { rows[1].payload.message.result = result('cancelled'); return rows; },
    timed_out: rows => { rows[1].payload.message.result = result('timed_out'); return rows; },
    before_dispatch: rows => [structuredClone(rows[1]), ...rows],
    duplicate_dispatch: rows => [rows[0], structuredClone(rows[0]), rows[1]],
  };
  for (const [outcome, mutate] of Object.entries(cases)) {
    const rows = resequence(mutate(structuredClone(source))), before = structuredClone(rows);
    const report = auditActionStalls(rows);
    assert.equal(report.dispatched, 1, outcome); assert.equal(report.outcomes[outcome], 1, outcome);
    assert.equal(report.outcomes.done, 0, outcome); assert.equal(report.observedBadFraction, 0, outcome);
    assert.equal(report.complete, false, outcome); assert.equal(report.flagged, false, outcome);
    assert.deepEqual(rows, before);
    const path = join(directory(t), 'uncertain'); writeFileSync(path, rows.map(JSON.stringify).join('\n') + '\n');
    const execution = run(path); assert.equal(execution.status, 0, execution.stderr);
    assert.deepEqual(JSON.parse(execution.stdout), report);
  }
});

test('missing receipts cannot inflate a bad ratio; an incomplete flagged run is still incomplete', t => {
  for (const [bad, flagged] of [[5, false], [6, true]]) {
    const f = fixture(t, [...Array(bad).fill('failed'), ...Array(10 - bad).fill('missing')]);
    const report = auditActionStalls(f.rows);
    assert.equal(report.dispatched, 10); assert.equal(report.observedBadFraction, bad / 10);
    assert.equal(report.flagged, flagged); assert.equal(report.complete, false);
  }
});

test('excluded operations and foreign receipts cannot create dispatches or resolve ambiguous roots', t => {
  const rows = fixture(t, ['done']).rows;
  const excluded = structuredClone(rows[0]); excluded.body = otherBody;
  excluded.payload.message.params.body = otherBody; excluded.payload.message.method = 'mc.query';
  rows[1].body = null;
  const report = auditActionStalls(resequence([rows[0], excluded, rows[1]]));
  assert.equal(report.dispatched, 1); assert.equal(report.outcomes.ambiguous, 1);
  const foreign = structuredClone(rows[1]); foreign.payload.message.id = id(100);
  const justForeign = auditActionStalls(resequence([foreign])); assert.equal(justForeign.dispatched, 0);
  const justExcluded = auditActionStalls(resequence([excluded])); assert.equal(justExcluded.dispatched, 0);
});

test('unknown/invalid/redacted coordinates stay unknown; coordinates are scoped not physical cells', t => {
  const rows = fixture(t, Array(9).fill('done')).rows;
  const requests = rows.filter(r => r.direction === 'to_adapter');
  requests[0].payload.message.params.args.x = '1';
  requests[1].payload.message.params.args.x = { sha256: 'f'.repeat(64) };
  delete requests[2].payload.message.params.args.z;
  requests[3].payload.message.params.args.y = 1.25;
  requests[4].payload.credential_redacted = true;
  requests[5].payload.message.params.args.x = 30_000_001;
  requests[6].payload.message.params.args.y = 2048;
  const report = auditActionStalls(rows);
  assert.equal(report.coordinateTargets.unknown, 7); assert.equal(report.coordinateTargets.known, 2);
  assert.equal(report.coordinateTargets.distinct, 2);
  assert.equal(report.targetIdentity, 'scoped_coordinate_targets_not_world_cells');
  assert.ok(!JSON.stringify(report).includes('dimension'));
});

test('source canaries/IDs/path/coordinates/text never appear in deterministic API/CLI output or new files', t => {
  const f = fixture(t, ['rejected', 'done']), rows = f.rows;
  const canaries = ['raw-private-note-canary', 'raw-private-server-canary', 'raw-private-action-canary', body, '29999871'];
  for (const r of rows) {
    r.server = canaries[1]; r.payload.message.id = canaries[2];
    if (r.direction === 'to_adapter') { r.payload.message.params.args.x = 29999871; r.payload.message.params.args.privateText = canaries[0]; }
    else r.payload.message.result.note = privatePayload(canaries[0]);
  }
  // Give each action a distinct ID while retaining canary substrings.
  rows[2].payload.message.id += '-second'; rows[3].payload.message.id += '-second';
  const path = join(f.dir, 'private-path-canary.ndjson');
  writeFileSync(path, rows.map(JSON.stringify).join('\n') + '\n');
  const before = readFileSync(path), files = readdirSync(f.dir), report = auditActionStalls(rows), execution = run(path);
  assert.equal(execution.status, 0, execution.stderr); assert.equal(execution.stderr, '');
  assert.deepEqual(JSON.parse(execution.stdout), report);
  for (const c of [...canaries, path, 'private-path-canary']) assert.ok(!execution.stdout.includes(c), c);
  assert.equal(run(path).stdout, execution.stdout); assert.deepEqual(readFileSync(path), before);
  assert.deepEqual(readdirSync(f.dir), files);
});

test('bounded reader and CLI fail closed with fixed safe errors and preserve bytes', t => {
  const dir = directory(t), valid = fixture(t, ['done'], { dir });
  for (const [name, bytes] of [['malformed-canary', '{"private-canary":\n'], ['tail-canary', '{"private-canary":'],
    ['blank', '\n'], ['invalid-utf8', Buffer.from([0xff, 10])], ['bad-row', '{}\n']]) {
    const path = join(dir, name); writeFileSync(path, bytes); assertSafeFailure(path, ['private-canary', path]);
  }
  const gap = structuredClone(valid.rows); gap[1].seq = gap[1].logical_time = 3;
  const badCause = structuredClone(valid.rows); badCause[1].payload.cause_seq = 500;
  const backwards = structuredClone(valid.rows); backwards[1].at = 0;
  for (const rows of [gap, badCause, backwards]) {
    const path = join(dir, `invalid-${readdirSync(dir).length}`); writeFileSync(path, rows.map(JSON.stringify).join('\n') + '\n');
    assertSafeFailure(path); assert.throws(() => auditActionStalls(rows), { message: INVALID_INPUT });
  }
  const oversized = join(dir, 'oversized'); writeFileSync(oversized, ''); truncateSync(oversized, MAX_BYTES + 1);
  assertSafeFailure(oversized);
  const longRow = join(dir, 'long-row'); writeFileSync(longRow, ' '.repeat(MAX_ROW_BYTES) + '\n'); assertSafeFailure(longRow);
  const tooMany = join(dir, 'too-many'); writeFileSync(tooMany, '{}\n'.repeat(MAX_ROWS + 1)); assertSafeFailure(tooMany);
  assert.throws(() => auditActionStalls(Array(MAX_ROWS + 1).fill({})), { message: INVALID_INPUT });
  const link = join(dir, 'link'); symlinkSync(valid.path, link); assertSafeFailure(link);
  const folder = join(dir, 'folder'); mkdirSync(folder);
  const rejected = run(folder); assert.equal(rejected.status, 2); assert.equal(rejected.stderr, INVALID_INPUT + '\n');
  const absent = run(join(dir, 'missing-private-canary')); assert.equal(absent.status, 2); assert.equal(absent.stderr, INVALID_INPUT + '\n');
  const extra = run(valid.path, ['--output', valid.path]); assert.equal(extra.status, 2);
  assert.equal(extra.stderr, INVALID_INPUT + '\n');
});

test('network guard used for every CLI child actually refuses networking', () => {
  const child = spawnSync(process.execPath, ['--require', guard, '-e', "require('node:net').connect(80, '127.0.0.1')"], { encoding: 'utf8' });
  assert.notEqual(child.status, 0); assert.match(child.stderr, /Networking disabled/);
});
