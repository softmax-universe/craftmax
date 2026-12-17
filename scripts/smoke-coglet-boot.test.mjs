import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

// Transport fixture only: exercises the real CLI/import graph without Rust builds,
// Minecraft, browser installation, credentials or model calls.
async function until(check, description) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    assert.ok(Date.now() < deadline, description);
    await delay(10);
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`Thin Flightdeck CLI boots against loopback daemon and closes on ${signal}`, { timeout: 8000 }, async t => {
    const requests = [], streams = new Set();
    const health = JSON.stringify({ ok: true, result: { pid: process.pid, state: 'ready' } });
    const daemon = createServer((req, res) => {
      requests.push(req.url);
      if (req.url === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(health);
      } else if (req.url === '/api/stream') {
        streams.add(res); res.on('close', () => streams.delete(res));
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('event: snapshot\ndata: {"mode":"resident"}\n\n');
      } else { res.writeHead(404); res.end(); }
    });
    t.after(async () => {
      daemon.closeAllConnections();
      await new Promise(resolve => daemon.close(resolve));
    });
    await once(daemon.listen(0, '127.0.0.1'), 'listening');
    const endpoint = `http://127.0.0.1:${daemon.address().port}`;
    const child = spawn(process.execPath, ['examples/flightdeck/run.mjs'], {
      env: { ...process.env, COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      const force = setTimeout(() => child.kill('SIGKILL'), 1000);
      try { await exited; } finally { clearTimeout(force); }
    });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    await until(() => {
      assert.equal(child.exitCode, null, `CLI exited before startup: ${stderr}`);
      return stdout.includes('\n');
    }, `CLI did not announce its listener: ${stderr}`);
    const { url: origin, mode } = JSON.parse(stdout.trim());
    assert.equal(mode, 'daemon-client');
    assert.equal(new URL(origin).hostname, '127.0.0.1');
    const get = path => fetch(origin + path, { signal: AbortSignal.timeout(2000) });
    const page = await get('/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /CraftMax Flightdeck/);
    const ready = await get('/health');
    assert.equal(ready.status, 200);
    assert.equal(await ready.text(), health, 'daemon health is forwarded unchanged');
    // The resident endpoint is forwarded, including its refusal; no JS aggregator.
    assert.equal((await get('/api/overview')).status, 404);
    const stream = await get('/api/stream');
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get('content-type'), /text\/event-stream/);
    const reader = stream.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /event: snapshot/);
    assert.deepEqual(requests, ['/health', '/api/overview', '/api/stream']);
    child.kill(signal);
    assert.deepEqual(await exited, { code: 0, signal: null }, stderr);
    assert.equal(stderr, '', 'no startup or shutdown errors');
    await reader.cancel().catch(() => {});
    await until(() => streams.size === 0, 'shutdown must close upstream SSE subscription');
    await assert.rejects(get('/'), 'Flightdeck listener must be closed');
    const stillReady = await fetch(endpoint + '/health', { signal: AbortSignal.timeout(1000) });
    assert.equal(stillReady.status, 200, 'Flightdeck shutdown must not stop the separately owned daemon');
  });
}
