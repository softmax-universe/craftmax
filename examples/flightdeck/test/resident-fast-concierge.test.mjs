import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const bin = process.env.COGLET_BIN;
const until = async fn => {
  const end = Date.now() + 15000;
  do { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } while (Date.now() < end);
  throw new Error('native Fast condition timed out');
};

test('native chat and voice answer via Fast once without Slow or adapter work', { skip: !bin }, async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'craftmax-fast-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const requests = [];
  const model = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    requests.push(JSON.parse(raw));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ route: 'answer', concierge_reply: 'Hello from Fast.' }) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
  });
  await once(model.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { model.closeAllConnections(); model.close(); });
  const init = spawn(bin, ['--init', '--approve-bootstrap', path.join(root, 'state')], { stdio: 'ignore' });
  assert.equal((await once(init, 'exit'))[0], 0);
  const child = spawn(bin, ['--daemon', path.join(root, 'state'), '127.0.0.1:0'], {
    env: { ...process.env, CRAFTMAX_FAST_MODEL: 'fast-fixture', CRAFTMAX_MODEL: 'slow-must-not-run', LLM_MODEL: 'gpt-5.4', CRAFTMAX_MODEL_KEY: 'offline-fixture', CRAFTMAX_MODEL_URL: `http://127.0.0.1:${model.address().port}/v1/chat/completions` }, stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => { if (child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); } });
  let stdout = '', stderr = '';
  child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
  const ready = await until(() => {
    if (child.exitCode !== null) throw new Error(stderr);
    for (const line of stdout.split('\n')) { try { const v = JSON.parse(line); if (v.listen) return { origin: `http://${v.listen}` }; } catch {} }
  });
  const get = async p => (await fetch(ready.origin + p)).json();
  for (const [i, command] of ['chat', 'voice'].entries()) {
    const admitted = await (await fetch(ready.origin + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: command, turn: String(i + 1).padStart(32, "0"), text: 'Hello' }) })).json();
    assert.equal(admitted.ok, true, JSON.stringify(admitted));
    const overview = await until(async () => {
      const v = await get('/api/overview');
      return v.chat?.filter(c => c.role === 'cogent').length === i + 1 && !v.status.busy && v;
    });
    assert.deepEqual(overview.chat.filter(c => c.role === 'cogent').map(c => c.text), Array(i + 1).fill('Hello from Fast.'));
    assert.equal(requests.length, i + 1, 'no Slow round-trip');
  }
  for (const request of requests) {
    assert.equal(request.model, 'fast-fixture');
    assert.equal(request.reasoning_effort, undefined);
    assert.equal(request.max_tokens ?? request.max_completion_tokens, 512);
  }
  const trace = await get('/api/trace');
  assert(!trace.entries.some(e => e.capability === 'minecraft.act'));
});
