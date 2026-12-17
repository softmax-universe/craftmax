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

const liveOriginArg = (() => {
  const idx = process.argv.indexOf('--live-origin');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return process.env.CRAFTMAX_SMOKE_ORIGIN?.trim() || null;
})();

if (liveOriginArg) {
  // Non-inference live S0/S8 gate against a caller-managed Flightdeck + resident daemon.
  const deadline = Date.now() + 30_000;
  let healthy = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${liveOriginArg}/health`, { signal: AbortSignal.timeout(1000) });
      const body = await res.json();
      if (res.ok && body.ok === true && body.result?.state === 'ready') {
        healthy = true;
        break;
      }
    } catch { /* wait for Flightdeck readiness */ }
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(healthy, true, `live Flightdeck health timed out at ${liveOriginArg}`);
  let liveDeck;
  try {
    liveDeck = await openDeck(liveOriginArg);
    const { page, pageErrors } = liveDeck;
    await page.locator('#connection').filter({ hasText: 'retained panels recovered' }).waitFor();
    await uiHygiene(page);
    for (const op of ['pause', 'resume', 'stop', 'resume']) {
      if (op === 'pause') {
        await page.locator('#tab-coglets').click();
        await page.locator('#raw-details').evaluate(d => { d.open = true; });
      }
      const response = page.waitForResponse(
        r => r.request().method() === 'POST' && r.url().endsWith('/api/command') && JSON.parse(r.request().postData()).op === op,
      );
      await page.locator('#' + op).click();
      assert.equal((await (await response).json()).ok, true, `${op} accepted by live daemon`);
      if (op === 'pause') {
        await page.locator('#raw-details').evaluate(d => { d.open = false; });
        await page.locator('#tab-transcript').click();
      }
    }
    const postHealth = await (await fetch(`${liveOriginArg}/health`)).json();
    assert.equal(postHealth.result?.paused, false, 'live smoke leaves daemon unpaused');
    if (process.env.CRAFTMAX_SMOKE_SCREENSHOT) await page.screenshot({ path: process.env.CRAFTMAX_SMOKE_SCREENSHOT, fullPage: true });
    assert.deepEqual(pageErrors, []);
  } finally {
    await liveDeck?.close();
  }
  process.exit(0);
}

const bin = resolve(process.env.COGLET_BIN ?? 'examples/coglet-companion/target/release/craftmax-coglet-companion');
const directory = mkdtempSync(join(tmpdir(), 'coglet-smoke-'));
const root = join(directory, 'state');
let daemon, ui, deck;
let stderr = '';
async function boot() {
  const env = { ...process.env };
  // An empty variable still enables Fabric in the daemon. This offline gate
  // must omit adapter and provider configuration cleanly.
  for (const key of [
    'CRAFTMAX_FABRIC_URL',
    'ADAPTER_TOKEN_FILE',
    'CRAFTMAX_MODEL_URL',
    'CRAFTMAX_MODEL',
    'CRAFTMAX_MODEL_KEY',
    'OPENAI_BASE_URL',
    'OPENAI_MODEL',
    'LLM_MODEL',
    'OPENAI_API_KEY',
    'OPENROUTER_API_KEY',
  ]) {
    delete env[key];
  }
  daemon = spawn(bin, ['--daemon', root, '127.0.0.1:0'], {
    env,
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
  const productWal = join(root, 'guests', 'product.wal');
  const bootstrapWal = readFileSync(productWal);
  const daemonURL = await boot();
  const pid = daemon.pid;
  ui = await launch({ COGLET_DAEMON_URL: daemonURL, COMMAND_DECK_PORT: '0' });
  deck = await openDeck(ui.origin);
  const { page } = deck;
  async function control(op) {
    if (op === 'pause') {
      await page.locator('#tab-coglets').click();
      await page.locator('#raw-details').evaluate(d => { d.open = true; });
    }
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/command') && JSON.parse(r.request().postData()).op === op);
    await page.locator('#' + op).click();
    assert.equal((await (await response).json()).ok, true, op + ' accepted by daemon');
    if (op === 'pause') {
      await page.locator('#raw-details').evaluate(d => { d.open = false; });
      await page.locator('#tab-transcript').click();
    }
  }
  const traffic = [];
  page.on('request', request => traffic.push({ url: request.url(), method: request.method(), body: request.postData() }));
  await page.locator('#connection').filter({ hasText: 'retained panels recovered' }).waitFor();
  await uiHygiene(page);
  // Actual guest writes produce event/spend telemetry. Model requests are not
  // executed by JS and must not be misrepresented as completed speech/work.
  await page.locator('#input').fill('Check my inventory');
  await page.locator('#chat-form button').click();
  await page.locator('#admission').filter({ hasText: 'accepted' }).waitFor();
  await page.locator('#tab-coglets').click();
  await page.locator('#coglet-tab-product').click();
  await page.locator('#raw-details').evaluate(d => { d.open = true; });
  await page.locator('#spend').filter({ hasText: 'cost_usd' }).waitFor();
  assert.match(await page.locator('#spend').innerText(), /"cost_usd": null/);
  assert.match(await page.locator('#events').innerText(), /event/);
  // The resident now settles unconfigured model requests with a committed
  // unavailable reply rather than leaving a fabricated permanent planning turn.
  await page.locator('#chat').filter({ hasText: 'Planning is temporarily unavailable' }).waitFor();
  assert.match(await page.locator('#memory-detail').innerText(), /Unknown/);
  assert.match(await page.locator('#spend-total').innerText(), /unknown/);
  assert.equal(await page.locator('#build-canvas').evaluate(canvas => canvas.getContext('2d') != null), true);
  assert.equal(await page.locator('#memory-canvas').evaluate(canvas => canvas.getContext('2d') != null), true);
  const reports = (await page.locator('#build-plan').innerText()).trim().split(/\n(?=\{)/).map(JSON.parse);
  await page.locator('#raw-details').evaluate(d => { d.open = false; });
  await page.locator('#tab-transcript').click();
  const report = reports.at(-1);
  assert.equal(report.capability, 'product.report');
  assert.equal(report.args.status, 'needs_help');
  assert.equal(report.args.receipts, 0, 'unavailable model must not fabricate execution evidence');
  // The guest permits one active request. With model dispatch intentionally
  // absent, cancel it through the real controls before testing fresh voice.
  await control('pause');
  await control('resume');
  // Voice device boundary is authored; everything after final ASR uses the
  // served UI and the actual daemon. This is not an acoustic/browser ASR test.
  await page.reload();
  await page.locator('#connection').filter({ hasText: 'retained panels recovered' }).waitFor();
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
  await page.locator('#connection').filter({ hasText: 'retained panels recovered' }).waitFor();
  await page.locator('#tab-coglets').click();
  await page.locator('#coglet-tab-face').click();
  await page.locator('#duplex').click();
  await page.locator('#tab-transcript').click();
  await page.locator('#admission').filter({ hasText: 'accepted' }).waitFor().catch(async error => {
    console.error(await page.locator('body').innerText(), traffic);
    throw error;
  });
  const commands = () => traffic.filter(r => r.method === 'POST').map(r => JSON.parse(r.body));
  assert.equal(commands().filter(c => c.op === 'chat').length, 1);
  assert.equal(commands().filter(c => c.op === 'voice').length, 1);
  await control('pause');
  await control('resume');
  await control('stop');
  assert.deepEqual(commands().map(c => c.op), ['chat', 'pause', 'resume', 'voice', 'pause', 'resume', 'stop']);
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
  await deck.page.locator('#connection').filter({ hasText: 'retained panels recovered' }).waitFor();
  await deck.page.locator('#tab-coglets').click();
  await deck.page.locator('#raw-details').evaluate(d => { d.open = true; });
  assert.match(await deck.page.locator('#chat').innerText(), /Planning is temporarily unavailable/);
  assert.match(await deck.page.locator('#spend').innerText(), /cost_usd/);
  assert.match(await deck.page.locator('#spend-total').innerText(), /unknown/);
  assert.deepEqual(deck.pageErrors, []);
  await deck.page.locator('#raw-details').evaluate(d => { d.open = false; });
  await deck.page.locator('#tab-transcript').click();
  await uiHygiene(deck.page);
  if (process.env.CRAFTMAX_SMOKE_SCREENSHOT) await deck.page.screenshot({ path: process.env.CRAFTMAX_SMOKE_SCREENSHOT, fullPage: true });
  await deck.close(); deck = undefined; await ui.close(); ui = undefined;
  // Real process restart opens retained state without another --init.
  await halt();
  const retainedWal = readFileSync(productWal);
  assert.ok(retainedWal.length > bootstrapWal.length, 'accepted inputs persisted beyond bootstrap');
  assert.deepEqual(retainedWal.subarray(0, bootstrapWal.length), bootstrapWal, 'bootstrap history is retained');
  const reopened = await boot();
  assert.notEqual(daemon.pid, pid);
  assert.equal((await (await fetch(reopened + '/health')).json()).ok, true);
  assert.deepEqual(readFileSync(productWal), retainedWal, 'reopen preserves every pre-restart accepted write');
  const next = await (await fetch(reopened + '/api/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'voice', turn: '33333333333333333333333333333333', text: 'Hello after retained-state restart' }),
  })).json();
  assert.equal(next.ok, true, 'recovered sequence admits a new real guest commit');
  const continuedWal = readFileSync(productWal);
  assert.ok(continuedWal.length > retainedWal.length, 'new accepted write extends retained history');
  assert.deepEqual(continuedWal.subarray(0, retainedWal.length), retainedWal, 'restart never replaces prior commits');
  console.log('PASS native-daemon-release: Chromium UI, chat, final voice, controls, SSE spend, no model execution, UI reconnect and durable daemon reopen');
} finally {
  await deck?.close(); await ui?.close(); await halt();
  rmSync(directory, { recursive: true, force: true });
}
