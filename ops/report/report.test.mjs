import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, chmodSync, symlinkSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { WireLog, privatePayload } from '../../connector/wire-log.mjs';
import { validProjectedResult } from './projected-result.mjs';
import { ReportSnapshot, LookupAudit, serveReports, readablePage, readNDJSON } from './report.mjs';
const body = '00000000-0000-0000-0000-000000000001';
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'report-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'wire'); const log = new WireLog(path);
  const sent = log.wire({ server: 'reference', generation: 1, direction: 'to_adapter', message: { jsonrpc: '2.0', id: 'action-00000000-0000-0000-0000-000000000001', method: 'mc.reply', params: { body, args: { text: 'unmoderated requested line (never treated as shown)' }, deadline: 10000 } } });
  log.wire({ server: 'reference', generation: 1, direction: 'to_runtime', message: { jsonrpc: '2.0', id: sent.wire_id, result: { status: 'done', code: 'shown', note: '', evidence: { shown: 'Hello <script>', moderation: 'passed' } } } }, sent);
  log.close();
  const wire = readNDJSON(path), request = wire[0];
  const journal = [{ kind: 'owner-confirmed', session: request.session, server: request.server, generation: 1, body, id: sent.wire_id, at: wire[1].at, text: 'Hello <script>' }];
  const query = { body, from: request.at, to: request.at + 3600000 };
  return { dir, path, wire, journal, query };
}
test('T-OPS-report: scoped action, received result and actual shown journal text; immutable JSON and escaped page', t => {
  const f = fixture(t), snapshot = new ReportSnapshot(f.wire, f.journal);
  const report = snapshot.lookup(f.query);
  assert.equal(report.actions.length, 1); assert.equal(report.complete, true);
  assert.equal(report.actions[0].shown, f.journal[0].text);
  assert.deepEqual(report.records, f.wire);
  const page = readablePage(report); assert.ok(!page.includes('<script>')); assert.ok(page.includes('&lt;script&gt;'));
  f.wire[0].body = 'foreign'; f.journal[0].text = 'changed'; report.actions[0].shown = 'changed';
  assert.equal(snapshot.lookup(f.query).actions[0].shown, 'Hello <script>');
  assert.deepEqual(snapshot.lookup({ ...f.query, body: 'other' }).actions, []);
});
test('journal joins refuse foreign helper/server/session/generation/id, altered lines, duplicate confirmations and unreceived lines', t => {
  const f = fixture(t);
  for (const k of ['body', 'server', 'session', 'generation', 'id', 'text']) {
    const journal = structuredClone(f.journal); journal[0][k] = k === 'generation' ? 2 : 'foreign';
    assert.throws(() => new ReportSnapshot(f.wire, journal));
  }
  assert.throws(() => new ReportSnapshot(f.wire, [...f.journal, ...f.journal]));
  assert.throws(() => new ReportSnapshot(f.wire, [{ ...f.journal[0], text: 'x'.repeat(1001) }]));
  assert.throws(() => new ReportSnapshot(f.wire.slice(0, 1), f.journal));
  const missing = new ReportSnapshot(f.wire).lookup(f.query);
  assert.equal(missing.complete, false); assert.equal(missing.actions[0].line_state, 'unavailable');
  assert.equal(new ReportSnapshot(f.wire.slice(0, 1)).lookup(f.query).actions[0].receipt_state, 'missing');
});
test('half-open window, outside-window receipt, malformed logs and windows fail honestly', t => {
  const f = fixture(t);
  for (const query of [{ ...f.query, from: -1 }, { ...f.query, to: f.query.from }, { ...f.query, to: f.query.to + 1 }, { ...f.query, from: NaN }]) assert.throws(() => new ReportSnapshot(f.wire).lookup(query));
  assert.throws(() => new ReportSnapshot([...f.wire, f.wire[1]]));
  const late = structuredClone(f.wire); late[1].at += 100;
  const report = new ReportSnapshot(late, [{ ...f.journal[0], at: late[1].at }]).lookup({ ...f.query, to: f.query.from + 1 });
  assert.equal(report.actions.length, 1); assert.equal(report.records.length, 1); assert.equal(report.actions[0].receipt.at, late[1].at);
  writeFileSync(f.path, '{}'); assert.throws(() => readNDJSON(f.path), /tail/);
  symlinkSync(f.path, join(f.dir, 'link')); assert.throws(() => readNDJSON(join(f.dir, 'link')));
});
test('HTTP: no/wrong credential refused and durably logged; JSON/HTML authenticated; invalid calls logged without query/credential', async t => {
  const f = fixture(t), credential = randomBytes(32).toString('base64url'), auditPath = join(f.dir, 'audit'), audit = new LookupAudit(auditPath);
  t.after(() => audit.close());
  const server = await serveReports({ snapshot: new ReportSnapshot(f.wire, f.journal), credential, audit });
  t.after(() => new Promise(r => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}/lookup`;
  for (const headers of [{}, { Authorization: 'Bearer wrong' }]) assert.equal((await fetch(url, { method: 'POST', headers, body: JSON.stringify(f.query) })).status, 401);
  for (const accept of ['application/json', 'text/html']) {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${credential}`, Accept: accept }, body: JSON.stringify(f.query) });
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store');
    const text = await res.text(); assert.ok(text.includes(accept === 'text/html' ? '&lt;script&gt;' : 'Hello <script>'));
  }
  assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${credential}` } })).status, 400);
  const entries = readNDJSON(auditPath); assert.deepEqual(entries.map(r => r.outcome), ['refused', 'refused', 'returned', 'returned', 'invalid']);
  const raw = readFileSync(auditPath, 'utf8'); for (const secret of [credential, body, 'Hello', 'wrong']) assert.ok(!raw.includes(secret));
  audit.close();
  assert.equal((await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${credential}` }, body: JSON.stringify(f.query) })).status, 503);
  assert.equal((await fetch(url)).status, 503);
});
test('audit rejects symlinks and permissive files; weak credentials refused', async t => {
  const f = fixture(t), p = join(f.dir, 'audit'); writeFileSync(p, ''); chmodSync(p, 0o644);
  assert.throws(() => new LookupAudit(p)); symlinkSync(p, join(f.dir, 'audit-link')); assert.throws(() => new LookupAudit(join(f.dir, 'audit-link')));
  chmodSync(p, 0o600); writeFileSync(p, '{"partial":'); assert.throws(() => new LookupAudit(p), /tail/);
  await assert.rejects(serveReports({ credential: 'short' }));
});
test('duplicate root receipts and privacy-redacted results never claim complete', t => {
  const f = fixture(t), duplicate = structuredClone(f.wire[1]);
  duplicate.seq = duplicate.logical_time = 3; duplicate.body = null; duplicate.payload.cause_seq = null;
  const snapshot = new ReportSnapshot([...f.wire, duplicate]);
  assert.equal(snapshot.lookup(f.query).actions[0].receipt_state, 'ambiguous');
  assert.equal(snapshot.lookup(f.query).complete, false);
  const redacted = structuredClone(f.wire); redacted[1].payload.credential_redacted = true;
  assert.equal(new ReportSnapshot(redacted).lookup(f.query).complete, false);
  assert.throws(() => new ReportSnapshot(redacted, f.journal));
  assert.throws(() => { snapshot.lookup(f.query).records[0].payload.message.params.body = 'mutated'; });
});
test('real CLI startup loads private token and bounded evidence; serves and shuts down without credential output', { timeout: 10000 }, async t => {
  const f = fixture(t), token = randomBytes(32).toString('base64url');
  const secret = join(f.dir, 'token'), journal = join(f.dir, 'journal'), audit = join(f.dir, 'audit');
  writeFileSync(secret, token, { mode: 0o600 }); writeFileSync(journal, f.journal.map(JSON.stringify).join('\n') + '\n');
  const child = spawn(process.execPath, [new URL('./serve.mjs', import.meta.url).pathname, f.path, journal, audit], {
    env: { ...process.env, CRAFTMAX_REPORT_TOKEN_FILE: secret, CRAFTMAX_REPORT_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  let output = '', errors = ''; child.stderr.on('data', b => errors += b);
  const url = await new Promise((resolve, reject) => {
    child.once('exit', () => reject(Error('CLI exited before ready: ' + errors)));
    child.stdout.on('data', b => { output += b; const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/lookup/); if (m) resolve(m[0]); });
  });
  const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(f.query) });
  assert.equal(response.status, 200); assert.equal((await response.json()).actions[0].shown, 'Hello <script>');
  const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited;
  assert.ok(!output.includes(token)); assert.ok(!errors.includes(token));
  assert.equal(readNDJSON(audit)[0].outcome, 'returned');
});
test('pre-dispatch root receipt is contradictory, not an invisible duplicate', t => {
  const f = fixture(t), root = structuredClone(f.wire[1]), request = structuredClone(f.wire[0]), receipt = structuredClone(f.wire[1]);
  root.seq = root.logical_time = 1; root.body = null; root.payload.cause_seq = null;
  request.seq = request.logical_time = 2;
  receipt.seq = receipt.logical_time = 3; receipt.payload.cause_seq = 2;
  for (const row of [root, request, receipt]) row.at = f.query.from;
  assert.throws(() => new ReportSnapshot([root, request, receipt]), /receipt before dispatch/);
});
test('CLI refuses audit aliases of wire, journal or credential (same path and hardlink) without changing input bytes', t => {
  for (const kind of ['wire', 'journal', 'credential']) for (const hardlink of [false, true]) {
    const f = fixture(t), secret = join(f.dir, 'token'), journal = join(f.dir, 'journal');
    const token = randomBytes(32).toString('base64url');
    writeFileSync(secret, token, { mode: 0o600 });
    writeFileSync(journal, f.journal.map(JSON.stringify).join('\n') + '\n', { mode: 0o600 });
    const source = { wire: f.path, journal, credential: secret }[kind], audit = hardlink ? join(f.dir, 'alias') : source;
    if (hardlink) linkSync(source, audit);
    const before = readFileSync(source);
    const result = spawnSync(process.execPath, [new URL('./serve.mjs', import.meta.url).pathname, f.path, journal, audit], {
      env: { ...process.env, CRAFTMAX_REPORT_TOKEN_FILE: secret, CRAFTMAX_REPORT_PORT: '0' }, encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 1, `${kind}/${hardlink}: startup must refuse, not listen`);
    assert.equal(result.stdout, ''); assert.ok(!result.stderr.includes(token));
    assert.deepEqual(readFileSync(source), before);
  }
});
test('error responses remain observed receipts, count toward ambiguity and cannot precede dispatch', t => {
  const f = fixture(t), error = structuredClone(f.wire[1]);
  delete error.payload.message.result; error.payload.message.error = { code: -32602, message: { sha256: 'f'.repeat(64) } };
  const only = new ReportSnapshot([f.wire[0], error]).lookup(f.query);
  assert.equal(only.complete, false); assert.equal(only.actions[0].receipt_state, 'error');
  assert.deepEqual(only.actions[0].error, error.payload.message.error);
  assert.deepEqual(only.actions[0].receipt, error);
  assert.ok(readablePage(only).includes('-32602'));
  const late = structuredClone(error); late.seq = late.logical_time = 3; late.payload.cause_seq = null; late.body = null; late.at += 100;
  const ambiguous = new ReportSnapshot([...f.wire, late]).lookup(f.query);
  assert.equal(ambiguous.complete, false); assert.equal(ambiguous.actions[0].receipt_state, 'ambiguous');
  assert.equal(ambiguous.actions[0].receipts.length, 2);
  assert.throws(() => new ReportSnapshot([...f.wire, late], f.journal));
  const outside = new ReportSnapshot([f.wire[0], { ...error, at: error.at + 100 }]).lookup({ ...f.query, to: f.query.from + 1 });
  assert.equal(outside.records.length, 1); assert.equal(outside.actions[0].receipt_state, 'error');
  assert.deepEqual(outside.actions[0].error, error.payload.message.error);
  const root = structuredClone(error), request = structuredClone(f.wire[0]), receipt = structuredClone(f.wire[1]);
  root.seq = root.logical_time = 1; root.body = null; root.payload.cause_seq = null;
  request.seq = request.logical_time = 2;
  receipt.seq = receipt.logical_time = 3; receipt.payload.cause_seq = 2;
  for (const r of [root, request, receipt]) r.at = f.query.from;
  assert.throws(() => new ReportSnapshot([root, request, receipt], f.journal), /before dispatch/);
});
test('in-window receipts and owner confirmations retain earlier dispatches, including null-helper root receipts', t => {
  const f = fixture(t), wire = structuredClone(f.wire), start = wire[0].at;
  wire[1].at = start + 100;
  for (const root of [false, true]) {
    if (root) { wire[1].body = null; wire[1].payload.cause_seq = null; }
    for (const shownAt of [start + 50, start + 200]) {
      const line = { ...f.journal[0], at: shownAt };
      const snapshot = new ReportSnapshot(wire, [line]);
      for (const at of [start + 100, shownAt]) {
        const report = snapshot.lookup({ body, from: at, to: at + 1 });
        assert.equal(report.actions.length, 1); assert.equal(report.complete, true);
        assert.equal(report.actions[0].shown, line.text); assert.equal(report.actions[0].shown_at, line.at);
        assert.equal(report.actions[0].dispatched_in_window, false);
        assert.ok(readablePage(report).includes('Hello &lt;script&gt;'));
        assert.ok(readablePage(report).includes('before window'));
        assert.ok(readablePage(report).includes(String(shownAt)));
        assert.deepEqual(report.records, at === start + 100 ? [wire[1]] : []);
      }
      assert.equal(snapshot.lookup({ body, from: start + 201, to: start + 202 }).actions.length, 0);
    }
  }
});
test('malformed and wrong-operation projected results never certify completeness or owner lines', t => {
  const f = fixture(t);
  for (const change of [
    w => { w[0].payload.message.method = 'mc.stop'; },
    w => { w[1].payload.message.result = {}; },
    w => { delete w[1].payload.message.result.note; },
    w => { w[1].payload.message.result.evidence = {}; },
    w => { w[1].payload.message.result.status = 'rejected'; },
  ]) {
    const wire = structuredClone(f.wire); change(wire);
    assert.throws(() => new ReportSnapshot(wire, f.journal));
    const report = new ReportSnapshot(wire).lookup(f.query);
    assert.equal(report.complete, false); assert.equal(report.actions[0].receipt_state, 'invalid');
  }
});
test('root receipt indexing preserves original sequence at equal timestamps', t => {
  const f = fixture(t), wire = structuredClone(f.wire);
  wire[1].body = null; wire[1].payload.cause_seq = null;
  const after = structuredClone(f.wire[1]); after.seq = after.logical_time = 3;
  after.at = wire[1].at;
  assert.deepEqual(new ReportSnapshot([...wire, after]).lookup(f.query).records.map(r => r.seq), [1, 2, 3]);
});
test('projected schema validates surviving structure and finite hashed enums without pretending to recover text', () => {
  const projected = raw => privatePayload({ result: raw }).result;
  const result = (status, code, evidence) => ({ status, code, note: '', evidence });
  for (const [op, raw] of [
    ['mc.stop', result('done', 'stopped', { cancelled: null })],
    ['mc.query', result('done', 'queried', { what: 'inventory', inventory: [{ item: 'minecraft:dirt', count: 64 }] })],
    ['mc.reply', result('done', 'shown', { shown: 'actual line', moderation: 'rewritten' })],
    ['mc.place', result('rejected', 'no_item', {})],
    ['mc.place', result('rejected', 'rate_limited', { retry_after_ms: 10 })],
  ]) assert.equal(validProjectedResult(op, projected(raw)), true, op);
  for (const [op, raw] of [
    ['mc.reply', result('done', 'shown', { shown: 'actual line', moderation: 'invalid' })],
    ['mc.query', result('done', 'queried', { what: 'inventory', blocks: [] })],
    ['mc.query', result('done', 'queried', { what: 'inventory', inventory: [{ item: 'minecraft:dirt', count: 65 }] })],
    ['mc.place', result('rejected', 'rate_limited', {})],
    ['mc.stop', result('done', 'shown', { shown: 'wrong op', moderation: 'passed' })],
  ]) assert.equal(validProjectedResult(op, projected(raw)), false, op);
});
test('projected owner query preserves exclusive yaw bounds', () => {
  const snapshot = {version:1, captured_at:1, pos:{x:0,y:78,z:0}, yaw:0, pitch:0,
    look:{x:0,y:0,z:1}, looking_at:null, entity:null, under_feet:null};
  const valid = yaw => validProjectedResult('mc.query', privatePayload({result:{
    status:'done', code:'queried', note:'', evidence:{what:'owner', owner_snapshot:{...snapshot,yaw}}
  }}).result);
  for (const yaw of [-180, 0, 179.999]) assert.equal(valid(yaw), true);
  for (const yaw of [-180.001, 180, 181]) assert.equal(valid(yaw), false);
});
test('one-hour lookup latency: full serialized page, 36000 actions (simulated throughput, no live-hour claim)', async t => {
  const f = fixture(t), wire = [], journal = [], begin = 1700000000000;
  // Independent complete recorded-session templates; never invent Paper receipts.
  for (let i = 0; i < 36000; i++) {
    const session = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const pair = structuredClone(f.wire); pair.forEach(r => { r.session = session; r.at = begin + i * 100; });
    wire.push(...pair); journal.push({ ...f.journal[0], session, at: begin + i * 100 });
  }
  const snapshot = new ReportSnapshot(wire, journal), times = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now(), report = snapshot.lookup({ body, from: begin, to: begin + 3600000 });
    assert.equal(report.actions.length, 36000); assert.equal(report.complete, true); assert.ok(readablePage(report).length > 1000000);
    times.push(performance.now() - start);
  }
  times.sort((a,b) => a-b); t.diagnostic(`1-hour / 36000 actions / 5 full lookup+HTML samples: median ${times[2].toFixed(1)} ms`);
  assert.ok(times[2] < 2000);
});
