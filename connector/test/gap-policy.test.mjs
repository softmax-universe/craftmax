import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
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
