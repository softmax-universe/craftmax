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
  let creates = 0, destination;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') { res.end('[]'); return; }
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
  const result = await runPolicy({ io, config: { ...config, factory: { sink: { kind: 'github', repo: 'fixture/adapter', apiUrl: `http://127.0.0.1:${server.address().port}` } } },
    taskFile, dataDir: join(dir, 'data'), synthesizedDir: join(dir, 'skills'), once: true });
  assert.equal(result.status, 'ticketed'); assert.equal(result.ticket.id, '42');
  assert.equal(destination, '/repos/fixture/adapter/issues'); assert.equal(creates, 1);
  assert.ok(io.calls.some(c => c.method === 'chat' && c.text.includes('ticket 42 https://github.invalid/42')));
});
