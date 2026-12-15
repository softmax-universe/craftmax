#!/usr/bin/env node
// Release gate: real persistent Rust/Wasm daemon + served Flightdeck + Chromium.
// No JS planner, model port, adapter executor or fabricated daemon response.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { launch } from '../examples/flightdeck/run.mjs';
import { openDeck, uiHygiene } from './smoke-coglet/dom.mjs';

const bin = resolve(process.env.COGLET_BIN ?? 'examples/coglet-companion/target/release/craftmax-coglet-companion');
const directory = mkdtempSync(join(tmpdir(), 'coglet-smoke-'));
const root = join(directory, 'state');
let daemon, ui, deck;
let stderr = '';
async function boot() {
  daemon = spawn(bin, ['--daemon', root, '127.0.0.1:0'], {
    env: { ...process.env, CRAFTMAX_FABRIC_URL: '', ADAPTER_TOKEN_FILE: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  daemon.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Native daemon startup deadline: ' + stderr)), 120000);
    const lines = createInterface({ input: daemon.stdout });
    daemon.once('error', fail);
    daemon.once('exit', fail);
    function fail(error) { clearTimeout(timer); lines.close(); reject(Error('Native daemon failed: ' + error + stderr)); }
    lines.once('line', line => {
      clearTimeout(timer); lines.close(); daemon.off('exit', fail); daemon.off('error', fail);
      try { const ready = JSON.parse(line); assert.equal(ready.state, 'ready'); resolve(`http://${ready.listen}`); }
      catch (error) { reject(error); }
    });
  });
}
async function halt() {
  if (!daemon || daemon.exitCode !== null || daemon.signalCode !== null) return;
  const exited = once(daemon, 'exit'); daemon.kill('SIGTERM'); await exited;
}
try {
  execFileSync(bin, ['--init', '--approve-bootstrap', root], { timeout: 120000 });
  const daemonURL = await boot();
  const pid = daemon.pid;
  ui = await launch({ COGLET_DAEMON_URL: daemonURL, COMMAND_DECK_PORT: '0' });
  deck = await openDeck(ui.origin);
  const { page } = deck;
  const traffic = [];
  page.on('request', request => traffic.push({ url: request.url(), method: request.method(), body: request.postData() }));
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('snapshot'));
  await uiHygiene(page);
  // Actual guest writes produce event/spend telemetry. Model requests are not
  // executed by JS and must not be misrepresented as completed speech/work.
  await page.locator('#input').fill('Check my inventory');
  await page.locator('#chat-form button').click();
  await page.waitForFunction(() => document.querySelector('#admission').textContent.includes('accepted'));
  await page.waitForFunction(() => document.querySelector('#spend').textContent.includes('cost_usd'));
  assert.match(await page.locator('#spend').innerText(), /"cost_usd": null/);
  assert.match(await page.locator('#events').innerText(), /event/);
  assert.match(await page.locator('#chat').innerText(), /Unknown/);
  assert.match(await page.locator('#memory').innerText(), /Unknown/);
  assert.match(await page.locator('#build-plan').innerText(), /Unknown/);
  // Voice device boundary is authored; everything after final ASR uses the
  // served UI and the actual daemon. This is not an acoustic/browser ASR test.
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('snapshot'));
  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Hello from final voice input' }], { isFinal: true })] }); }
      abort() {} stop() {}
    };
  });
  // Recognition class is captured on mount, so install before the next load.
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Hello from final voice input' }], { isFinal: true })] }); }
      abort() {} stop() {}
    };
  });
  await page.reload();
  await page.locator('#duplex').click();
  await page.waitForFunction(() => document.querySelector('#admission').textContent.includes('accepted'));
  const commands = () => traffic.filter(r => r.method === 'POST').map(r => JSON.parse(r.body));
  assert.equal(commands().filter(c => c.op === 'chat').length, 1);
  assert.equal(commands().filter(c => c.op === 'voice').length, 1);
  await page.locator('#pause').click();
  await page.waitForFunction(() => document.querySelector('#events').textContent.includes('pause'));
  await page.locator('#resume').click();
  await page.waitForFunction(() => document.querySelector('#events').textContent.includes('resume'));
  await page.locator('#stop').click();
  await page.waitForFunction(() => document.querySelector('#events').textContent.includes('stop'));
  assert.deepEqual(commands().map(c => c.op), ['chat', 'voice', 'pause', 'resume', 'stop']);
  assert.ok(traffic.every(r => new URL(r.url).origin === ui.origin), 'browser communicates only with UI facade');
  assert.ok(traffic.every(r => ['/', '/api/stream', '/api/command'].includes(new URL(r.url).pathname)), 'no legacy API or pollers');
  const health = await (await fetch(ui.origin + '/health')).json();
  assert.equal(health.result.pid, pid, 'same resident process owns every input');
  if (process.platform === 'linux') {
    for (const task of readdirSync(`/proc/${pid}/task`))
      assert.equal(readFileSync(`/proc/${pid}/task/${task}/children`, 'utf8').trim(), '', 'Rust daemon has no child executors');
  }
  // Closing/reopening the UI cannot close, initialize, or replace native state.
  await deck.close(); deck = undefined; await ui.close();
  ui = await launch({ COGLET_DAEMON_URL: daemonURL, COMMAND_DECK_PORT: '0' });
  assert.equal((await (await fetch(ui.origin + '/health')).json()).result.pid, pid);
  deck = await openDeck(ui.origin);
  await deck.page.waitForFunction(() => document.querySelector('#connection').textContent.includes('snapshot'));
  assert.match(await deck.page.locator('#chat').innerText(), /Unknown/);
  assert.deepEqual(deck.pageErrors, []);
  await uiHygiene(deck.page);
  if (process.env.CRAFTMAX_SMOKE_SCREENSHOT) await deck.page.screenshot({ path: process.env.CRAFTMAX_SMOKE_SCREENSHOT, fullPage: true });
  await deck.close(); deck = undefined; await ui.close(); ui = undefined;
  // Real process restart opens retained state without another --init.
  await halt();
  const reopened = await boot();
  assert.notEqual(daemon.pid, pid);
  assert.equal((await (await fetch(reopened + '/health')).json()).ok, true);
  console.log('PASS native-daemon-release: Chromium UI, chat, final voice, controls, SSE spend, no model execution, UI reconnect and durable daemon reopen');
} finally {
  await deck?.close(); await ui?.close(); await halt();
  rmSync(directory, { recursive: true, force: true });
}
