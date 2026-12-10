import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPolicy } from '../../skills/cogent/policy.mjs';
import { config, FixtureAide } from '../../skills/cogent/tests/fixture.mjs';

test('policy delivers gaps to its host-configured GitHub repository and reports the actual issue', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gap-policy-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let creates = 0, destination, failLookup = true;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') { if (failLookup) res.statusCode = 503; res.end('[]'); return; }
    let raw = ''; for await (const chunk of req) raw += chunk;
    destination = req.url; creates++;
    const body = JSON.parse(raw).body;
    assert.ok(body.includes('"target_repo": "fixture/adapter"'));
    res.end(JSON.stringify({ number: 42, html_url: 'https://github.invalid/42' }));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const previous = process.env.GITHUB_TOKEN; process.env.GITHUB_TOKEN = 'fixture-only';
  t.after(() => { if (previous === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = previous; });
  const taskFile = join(dir, 'task.json');
  await writeFile(taskFile, JSON.stringify({ id: 'trade', text: 'trade', requester: config.owner }));
  const io = new FixtureAide();
  const options = { io, config: { ...config, factory: { sink: { kind: 'github', repo: 'fixture/adapter', apiUrl: `http://127.0.0.1:${server.address().port}` } } },
    taskFile, dataDir: join(dir, 'data'), synthesizedDir: join(dir, 'skills'), once: true };
  process.env.GITHUB_TOKEN = '\u20ac'; // Actual header refusal precedes any request.
  await assert.rejects(runPolicy(options), error => error instanceof TypeError && error.ticketNotSent === true);
  process.env.GITHUB_TOKEN = 'fixture-only';
  await assert.rejects(runPolicy(options), error => error.ticketNotSent === true);
  assert.equal(creates, 0);
  failLookup = false;
  const result = await runPolicy(options);
  assert.equal(result.status, 'ticketed'); assert.equal(result.ticket.id, '42');
  assert.equal(destination, '/repos/fixture/adapter/issues'); assert.equal(creates, 1);
  assert.ok(io.calls.some(c => c.method === 'chat' && c.text.includes('ticket 42 https://github.invalid/42')));
});

test('policy preserves legacy Factory webhook delivery and restart deduplication', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gap-policy-legacy-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let creates = 0, delivered;
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    creates++; delivered = JSON.parse(raw);
    assert.equal(req.headers['idempotency-key'], 'craftmax:gap:mc.trade');
    assert.equal(req.headers['x-factory'], 'fixture');
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: 'legacy-42', url: 'https://factory.invalid/42' }));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const taskFile = join(dir, 'task.json'), command = { id: 'trade', text: 'trade', requester: config.owner };
  await writeFile(taskFile, JSON.stringify(command));
  const io = new FixtureAide(), options = { io, config: { ...config, factory: { sink: {
    type: 'webhook', url: `http://127.0.0.1:${server.address().port}`, headers: { 'X-Factory': 'fixture' },
  } } }, taskFile, dataDir: join(dir, 'data'), synthesizedDir: join(dir, 'skills'), once: true };
  const result = await runPolicy(options);
  assert.equal(result.status, 'ticketed'); assert.equal(result.ticket.id, 'legacy-42');
  assert.deepEqual(delivered.request, command);
  assert.deepEqual(delivered.missingOps, ['mc.trade']);
  assert.equal(delivered.status, 'submitting');
  assert.equal((await runPolicy(options)).ticket.id, 'legacy-42');
  assert.equal(creates, 1);
  assert.ok(io.calls.some(c => c.method === 'chat' && c.text.includes('ticket legacy-42 https://factory.invalid/42')));
});

test('policy delivers and dedupes long missing-operation lists through legacy and canonical file sinks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gap-policy-many-ops-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Trusted intent metadata includes the body operation; prose hints must not
  // silently widen this list (the classifier's strategy is not authoritative).
  const requiredOps = [...Array.from({ length: 40 }, (_, i) => `mc.capability_${i}`), 'mc.trade'];
  for (const legacy of [false, true]) {
    const dataDir = join(dir, String(legacy)), taskFile = join(dir, `task-${legacy}.json`), path = join(dir, `tickets-${legacy}.jsonl`);
    const command = { id: 'many-ops', text: 'trade', requester: config.owner, requiredOps };
    await writeFile(taskFile, JSON.stringify(command));
    const options = { io: new FixtureAide(), config: { ...config, factory: { sink: { [legacy ? 'type' : 'kind']: 'file', path } } },
      taskFile, dataDir, synthesizedDir: join(dir, 'skills'), once: true };
    const first = await runPolicy(options);
    assert.equal(first.status, 'ticketed');
    assert.equal((await runPolicy(options)).ticket.id, first.ticket.id);
    const rows = (await readFile(path, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(rows.length, 1);
    const missingOps = [...requiredOps].sort();
    assert.deepEqual(rows[0][legacy ? 'missingOps' : 'missing_ops'], missingOps);
    if (legacy) {
      assert.deepEqual(rows[0].request, command);
      assert.equal(rows[0].dedupe_key, `craftmax:gap:${missingOps.join('-')}`);
    } else assert(rows[0].dedupe_key.length <= 512);
    const restarted = await runPolicy({ ...options, dataDir: join(dir, `restart-${legacy}`) });
    assert.equal(restarted.ticket.id, first.ticket.id);
    assert.equal(restarted.ticket.duplicate, true);
    assert.equal((await readFile(path, 'utf8')).trim().split('\n').length, 1);
  }
});

test('policy clears preparation after confirmed pre-delivery ticket validation failure', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gap-policy-admission-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const taskFile = join(dir, 'task.json');
  await writeFile(taskFile, JSON.stringify({ id: 'bad-admission', text: 'trade', requester: config.owner }));
  const options = { io: new FixtureAide(), config: { ...config, factory: { bodyKind: 'x'.repeat(65) } },
    taskFile, dataDir: join(dir, 'data'), synthesizedDir: join(dir, 'skills'), once: true };
  await assert.rejects(runPolicy(options), error => /invalid ticket body_kind/.test(error.message) && error.ticketNotSent === true);
  const state = JSON.parse(await readFile(join(options.dataDir, 'requests.json'), 'utf8'));
  assert.deepEqual(state.entries, {});
  options.config.factory.bodyKind = 'allay';
  assert.equal((await runPolicy(options)).status, 'ticketed');
});

test('policy files a fresh GitHub issue after capability resolution, excluding old closed markers', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gap-policy-github-cycle-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const issues = [];
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') { res.end(JSON.stringify(issues)); return; }
    let raw = ''; for await (const chunk of req) raw += chunk;
    const issue = { number: issues.length + 1, body: JSON.parse(raw).body,
      html_url: `https://github.invalid/${issues.length + 1}`, state: 'closed' };
    issues.push(issue); res.end(JSON.stringify(issue));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const previous = process.env.GITHUB_TOKEN; process.env.GITHUB_TOKEN = 'fixture-only';
  t.after(() => { if (previous === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = previous; });
  const taskFile = join(dir, 'task.json'), io = new FixtureAide();
  const options = { io, config: { ...config, factory: { capabilityMappings: { 'mc.trade': 'fixture_trade' },
    sink: { kind: 'github', repo: 'fixture/adapter', apiUrl: `http://127.0.0.1:${server.address().port}` } } },
    taskFile, dataDir: join(dir, 'data'), synthesizedDir: join(dir, 'skills'), once: true };
  const command = id => writeFile(taskFile, JSON.stringify({ id, text: 'trade', requester: config.owner }));
  await command('first');
  assert.equal((await runPolicy(options)).ticket.id, '1');
  await command('active-duplicate');
  assert.equal((await runPolicy(options)).ticket.id, '1');
  io.reg.apps[0].actuators.push({ name: 'fixture_trade', args: { type: 'object' } });
  await runPolicy(options); io.reg.apps[0].actuators.pop();
  await command('recurrence');
  assert.equal((await runPolicy(options)).ticket.id, '2');
  await command('recurrent-duplicate');
  assert.equal((await runPolicy(options)).ticket.id, '2');
  assert.equal(issues.length, 2);
});

test('default policy files a fresh ticket when a resolved capability disappears again', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gap-policy-recurrence-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const taskFile = join(dir, 'task.json'), io = new FixtureAide();
  const available = { ...config, factory: { capabilityMappings: { 'mc.trade': 'fixture_trade' } } };
  const options = { io, config: available, taskFile, dataDir: join(dir, 'data'), synthesizedDir: join(dir, 'skills'), once: true };
  const command = id => writeFile(taskFile, JSON.stringify({ id, text: 'trade', requester: config.owner }));
  await command('first');
  const first = await runPolicy(options);
  io.reg.apps[0].actuators.push({ name: 'fixture_trade', args: { type: 'object' } });
  await runPolicy({ ...options, config: available });
  io.reg.apps[0].actuators.pop();
  await command('second');
  const second = await runPolicy({ ...options, config: available });
  assert.notEqual(second.ticket.id, first.ticket.id);
  assert.equal(second.ticket.receipt.status, 'created');
  assert.equal((await runPolicy({ ...options, config: available })).ticket.id, second.ticket.id);
  const rows = (await readFile(join(options.dataDir, 'factory-tickets.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2);
});
