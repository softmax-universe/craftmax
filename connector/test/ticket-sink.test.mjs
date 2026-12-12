import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createTicketSink, validateTicket } from '../ticket-sink.mjs';

const ticket = (key = 'trade-v1') => ({ dedupe_key: key, gap_kind: 'missing_capability', target_repo: 'example/adapter', player_request: 'Trade with a villager', missing_ops: ['mc.trade'], advertised_ops: ['mc.stop'], body_kind: 'allay', summary: 'Add villager trading', created_at: '2026-12-06T12:00:00Z' });
async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tickets-'));
  t.after(() => rm(dir, { recursive: true, force: true })); return dir;
}
async function server(t, handle) {
  const calls = [];
  const s = createServer(async (req, res) => {
    try {
      let raw = ''; for await (const c of req) raw += c;
      const call = { method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null }; calls.push(call);
      const result = await handle(call, res);
      if (!res.writableEnded) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result)); }
    } catch { res.statusCode = 500; res.end('{}'); }
  });
  s.listen(0, '127.0.0.1'); await once(s, 'listening');
  t.after(() => { s.closeAllConnections(); return new Promise(resolve => s.close(resolve)); });
  return { url: `http://127.0.0.1:${s.address().port}`, calls };
}

test('strict ticket fields/types/limits validated before any I/O', async t => {
  const sink = createTicketSink({ kind: 'file', path: path.join(await folder(t), 'out.jsonl') });
  for (const bad of [null, {}, { ...ticket(), extra: true }, ...Object.keys(ticket()).map(k => { const x = ticket(); delete x[k]; return x; }),
    { ...ticket(), dedupe_key: '' }, { ...ticket(), target_repo: '../bad' }, { ...ticket(), gap_kind: 'unknown' }, { ...ticket(), missing_ops: 'mc.trade' },
    { ...ticket(), advertised_ops: [4] }, { ...ticket(), advertised_ops: ['mc.stop', 'mc.stop'] }, { ...ticket(), missing_ops: ['bad'] },
    { ...ticket(), missing_ops: new Array(1) }, { ...ticket(), advertised_ops: new Array(1) },
    { ...ticket(), body_kind: false }, { ...ticket(), player_request: 'x'.repeat(16001) }, { ...ticket(), created_at: 'yesterday' }, { ...ticket(), created_at: '2026-02-30T12:00:00Z' }]) {
    assert.throws(() => sink.submit(bad), /invalid ticket/);
  }
  assert.deepEqual(validateTicket({ ...ticket(), gap_kind: 'synthesis_failed', missing_ops: [] }).missing_ops, []);
  for (const config of [{}, { kind: 'bad' }, { kind: 'file' }, { kind: 'webhook', url: 'http://external.example' }, { kind: 'webhook', url: 'https://user:secret@example.com' }, { kind: 'github', repo: '../x' }]) assert.throws(() => createTicketSink(config));
});

test('file persists structured JSONL and dedupes concurrently, across instances and restart', async t => {
  const filename = path.join(await folder(t), 'nested/out.jsonl');
  const config = { kind: 'file', path: filename };
  const sinks = Array.from({ length: 5 }, () => createTicketSink(config));
  const results = await Promise.all(sinks.map(s => s.submit(ticket())));
  assert.equal(results.filter(r => r.status === 'created').length, 1);
  assert.equal(new Set(results.map(r => r.ticket_id)).size, 1);
  assert.equal((await createTicketSink(config).submit(ticket())).status, 'duplicate');
  const second = await sinks[0].submit(ticket('other'));
  assert.notEqual(second.ticket_id, results[0].ticket_id);
  const rows = (await readFile(filename, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2); for (const [k, v] of Object.entries(ticket())) assert.deepEqual(rows[0][k], v);
  assert.equal(new URL(second.url).protocol, 'file:');
});

test('file cross-process lock prevents duplicate writes and corrupt file fails closed', async t => {
  const filename = path.join(await folder(t), 'tickets.jsonl');
  const script = `import {createTicketSink} from ${JSON.stringify(new URL('../ticket-sink.mjs', import.meta.url).href)}; await createTicketSink(${JSON.stringify({kind:'file',path:filename})}).submit(${JSON.stringify(ticket())});`;
  await Promise.all(Array.from({ length: 4 }, async () => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'pipe' });
    const [code] = await once(p, 'exit'); assert.equal(code, 0);
  }));
  assert.equal((await readFile(filename, 'utf8')).trim().split('\n').length, 1);
  await writeFile(filename, '{"partial":');
  await assert.rejects(createTicketSink({ kind: 'file', path: filename }).submit(ticket()), /incomplete/);
});

test('file duplicate retries failed file sync without requiring directory reads', async t => {
  const root = await folder(t), filename = path.join(root, 'a/b/tickets.jsonl');
  const script = `
    import assert from 'node:assert/strict';
    import fs from 'node:fs/promises';
    import path from 'node:path';
    import {syncBuiltinESMExports} from 'node:module';
    const filename = ${JSON.stringify(filename)}, realOpen = fs.open, synced = [];
    let fail = true;
    fs.open = async (name, ...args) => {
      assert.equal(String(name), filename, 'must not require directory-read permission');
      const fd = await realOpen(name, ...args), sync = fd.sync.bind(fd);
      fd.sync = async () => {
        // POSIX permits fsync to reject descriptors not open for writing.
        if (args[0] === 'r') throw Object.assign(Error('read-only sync'), {code:'EBADF'});
        synced.push(String(name));
        if (fail) throw Object.assign(Error('file sync failed'), {code:'EIO'});
        return sync();
      };
      return fd;
    };
    syncBuiltinESMExports();
    const {createTicketSink} = await import(${JSON.stringify(new URL('../ticket-sink.mjs', import.meta.url).href)});
    const config = {kind:'file', path:filename}, ticket = ${JSON.stringify(ticket())};
    await assert.rejects(createTicketSink(config).submit(ticket), /file sync failed/);
    await assert.rejects(createTicketSink(config).submit(ticket), /file sync failed/);
    fail = false; synced.length = 0;
    assert.equal((await createTicketSink(config).submit(ticket)).status, 'duplicate');
    assert.deepEqual(synced, [filename]);
    assert.equal((await fs.readFile(filename, 'utf8')).trim().split('\\n').length, 1);
  `;
  const p = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; p.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(p, 'exit'); assert.equal(code, 0, stderr);
});

test('webhook POST uses optional env bearer and stable idempotency; duplicate receiver receipts survive restart', async t => {
  const seen = new Map();
  const s = await server(t, call => {
    assert.equal(call.method, 'POST'); assert.deepEqual(call.body, ticket());
    assert.equal(call.headers.authorization, 'Bearer fixture-webhook');
    const key = call.headers['idempotency-key']; assert.match(key, /^[a-f0-9]{64}$/);
    const status = seen.has(key) ? 'duplicate' : 'created'; seen.set(key, true);
    return { ticket_id: 't-1', url: 'https://tickets.example/1', status };
  });
  process.env.TICKET_TEST_BEARER = 'fixture-webhook'; t.after(() => delete process.env.TICKET_TEST_BEARER);
  const config = { kind: 'webhook', url: s.url, bearerEnv: 'TICKET_TEST_BEARER' };
  const sink = createTicketSink(config);
  const results = await Promise.all([sink.submit(ticket()), sink.submit(ticket())]);
  assert.deepEqual(results.map(r => r.status), ['created', 'duplicate']); assert.equal(s.calls.length, 1);
  assert.equal((await createTicketSink(config).submit(ticket())).status, 'duplicate'); assert.equal(s.calls.length, 2);
});

test('webhook unauthenticated mode, invalid receipt, HTTP failure and timeout do not memoize success or expose secrets', async t => {
  let mode = 'error';
  const s = await server(t, async (call, res) => {
    assert.equal(call.headers.authorization, undefined);
    if (mode === 'error') { res.statusCode = 503; return { secret: 'not-for-logs' }; }
    if (mode === 'invalid') return { status: 'created' };
    if (mode === 'slow') { await new Promise(r => setTimeout(r, 100)); return {}; }
    return { ticket_id: 'ok', url: null, status: 'created' };
  });
  const sink = createTicketSink({ kind: 'webhook', url: s.url, timeoutMs: 30 });
  await assert.rejects(sink.submit(ticket()), e => /HTTP 503/.test(e.message) && !e.message.includes('not-for-logs'));
  mode = 'invalid'; await assert.rejects(sink.submit(ticket()), /invalid ticket receipt/);
  mode = 'slow'; await assert.rejects(sink.submit(ticket()), /outcome may be uncertain/);
  mode = 'ok'; assert.equal((await sink.submit(ticket())).status, 'created');
  assert.equal(s.calls.length, 4);
  await assert.rejects(createTicketSink({ kind: 'webhook', url: s.url, bearerEnv: 'ABSENT_TICKET_CREDENTIAL' }).submit(ticket()), /credential unavailable/);
});

test('GitHub lists all states with pagination, creates issue with labels and dedupes closed issue after restart', async t => {
  const issues = Array.from({ length: 100 }, (_, i) => ({ number: i + 1, body: 'unrelated', html_url: `https://github.com/example/adapter/issues/${i + 1}` }));
  const old = process.env.GITHUB_TOKEN; process.env.GITHUB_TOKEN = 'fixture-github'; t.after(() => { if (old === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = old; });
  const s = await server(t, call => {
    assert.equal(call.headers.authorization, 'Bearer fixture-github');
    assert.equal(call.headers['x-github-api-version'], '2022-11-28');
    if (call.method === 'GET') {
      const url = new URL(call.url, 'http://localhost');
      assert.equal(url.pathname, '/repos/example/adapter/issues'); assert.equal(url.searchParams.get('state'), 'all');
      const page = Number(url.searchParams.get('page')); return issues.slice((page - 1) * 100, page * 100);
    }
    assert.deepEqual(call.body.labels, ['capability-gap']); assert.equal(call.body.title, ticket().summary);
    assert.ok(call.body.body.includes('"missing_ops": ['));
    const issue = { number: 101, html_url: 'https://github.com/example/adapter/issues/101', body: call.body.body, state: 'closed' }; issues.push(issue); return issue;
  });
  const config = { kind: 'github', repo: 'example/adapter', apiUrl: s.url, labels: ['capability-gap'] };
  const sink = createTicketSink(config);
  const result = await Promise.all([sink.submit(ticket()), sink.submit(ticket())]);
  assert.deepEqual(result.map(r => r.status), ['created', 'duplicate']);
  // GitHub/browser edits can normalize an existing issue body to CRLF.
  issues.at(-1).body = issues.at(-1).body.replaceAll('\n', '\r\n');
  const restarted = await createTicketSink(config).submit(ticket());
  assert.equal(restarted.status, 'duplicate');
  assert.equal(restarted.ticket_id, result[0].ticket_id);
  assert.equal(s.calls.filter(c => c.method === 'POST').length, 1);
  assert.equal(s.calls.filter(c => c.method === 'GET').length, 4);
  assert.throws(() => sink.submit({ ...ticket(), target_repo: 'other/repo' }), /differs/);
});

test('GitHub dedupe failure fails closed without POST; invalid creation receipt is rejected', async t => {
  const old = process.env.GITHUB_TOKEN; process.env.GITHUB_TOKEN = 'fixture-github'; t.after(() => { if (old === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = old; });
  let fail = true;
  const s = await server(t, (call, res) => {
    if (fail) { res.statusCode = 403; return {}; }
    return call.method === 'GET' ? [] : { number: 0 };
  });
  const sink = createTicketSink({ kind: 'github', repo: 'example/adapter', apiUrl: s.url });
  await assert.rejects(sink.submit(ticket()), /HTTP 403/); assert.equal(s.calls.length, 1);
  fail = false; await assert.rejects(sink.submit(ticket()), /invalid GitHub issue receipt/);
});
