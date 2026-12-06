// Bounded first-reply compatibility proof. This does NOT run or simulate an hour.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { recordedHourConnector } from './hour-connector.mjs';
import { fixture, until, sleep } from '../../driver/conformance/fixture.mjs';

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const state = mkdtempSync(resolve(tmpdir(), 'connector-hour-smoke-'));
const out = resolve(process.env.CRAFTMAX_HOUR_SMOKE_OUT ?? `${state}/evidence`);
mkdirSync(out, { recursive: true });
Object.assign(process.env, { CRAFTMAX_STATE: state, BIND: '127.0.0.1', MC_HOST: '127.0.0.1',
  MC_PORT: '29765', RCON_PORT: '29775', ADAPTER_PORT: '29785',
  SERVER_NAME: 'connector-hour-smoke', JAVA_TOOL_OPTIONS: '-XX:ActiveProcessorCount=2', PAPER_XMX: '2G' });
const stamp = () => ({ at: new Date().toISOString(), ms: performance.now() });
const record = (kind, data = {}) => appendFileSync(`${out}/events.jsonl`, JSON.stringify({ ...stamp(), kind, ...data }) + '\n');
const hash = p => createHash('sha256').update(readFileSync(`${root}/${p}`)).digest('hex');
const paths = ['connector/paper/hour-smoke.mjs', 'connector/paper/hour.mjs', 'connector/paper/hour-connector.mjs',
  'connector/paper/hour-replies.json', 'connector/index.mjs', 'minds/reply-filter/owner.js',
  'minds/reply-filter/rules.json', 'demo/server.sh', 'spec/v0.1/reference-limits.json'];
const replies = JSON.parse(readFileSync(`${root}/connector/paper/hour-replies.json`, 'utf8'));
const cleanups = [];
let c, f, started = false;
async function server(verb) {
  const result = await exec('bash', ['demo/server.sh', verb], { cwd: root, env: process.env, timeout: 300000 });
  record('server', { verb, stdout: result.stdout, stderr: result.stderr });
}
try {
  record('provenance', { sourceRevision: (await exec('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim(),
    dirty: (await exec('git', ['status', '--porcelain'], { cwd: root })).stdout,
    node: process.version, scope: 'bounded first-reply smoke, NOT actual-hour proof',
    sourceHashes: Object.fromEntries(paths.map(p => [p, hash(p)])),
    adapterJarSha256: hash('adapter/build/libs/craftmax-adapter.jar') });
  await server('up'); started = true;
  assert.equal(createHash('sha256').update(readFileSync(`${state}/paper/plugins/craftmax-adapter.jar`)).digest('hex'),
    hash('adapter/build/libs/craftmax-adapter.jar'));
  process.env.ADAPTER_TOKEN_FILE = `${state}/adapter.token`;
  process.env.RCON_PASSWORD = readFileSync(`${state}/rcon.secret`, 'utf8').trim();
  f = await fixture({ after: fn => cleanups.push(fn) });
  f.c.close(); await f.c.whenClosed();
  record('class-config', { response: await f.r.run('helper class Owner minor') });
  const auditPath = `${state}/paper/plugins/CraftmaxAdapter/actions.jsonl`;
  const auditRows = () => readFileSync(auditPath, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const baseline = auditRows().length;
  record('audit-baseline', { rows: baseline });
  const wire = [], ownerMessages = [], statuses = [];
  f.o.bot.on('messagestr', text => { ownerMessages.push(text); record('owner-message', { text }); });
  c = recordedHourConnector({ ledgerRoot: `${state}/text-safety`, body: f.body,
    owner: f.data.owner.player, ownerOnline: () => !f.o.bot._client.ended,
    servers: [{ id: 'hour', url: 'ws://127.0.0.1:29785', token: readFileSync(`${state}/adapter.token`, 'utf8').trim() }],
    log: entry => { const row = { ...stamp(), ...entry }; wire.push(row); record('wire', row); } });
  c.on('status', entry => { statuses.push(entry); record('status', { entry }); });
  c.start(); await until(() => c.routes.has(f.body));
  const announced = wire.find(w => w.message.method === 'body.appeared').message.params.data;
  assert.equal(announced.owner.player, f.data.owner.player);
  assert.equal(announced.owner.data_class, 'minor'); assert.equal(announced.owner.online, true);
  const limits = wire.find(w => w.message.result?.limits).message.result.limits;
  record('begin', { body: f.body, owner: announced.owner, limits });
  const outcomes = [];
  async function reply(text, expected) {
    const before = ownerMessages.length;
    const outcome = await c.act('mc.reply', f.body, { text });
    outcomes.push(outcome); record('outcome', { text, expected, outcome });
    assert.equal(outcome.source, 'adapter', JSON.stringify(outcome));
    assert.equal(outcome.result.code, 'shown');
    assert.deepEqual(outcome.result.evidence, { shown: expected, moderation: 'passed' });
    await until(() => ownerMessages.slice(before).includes(`${f.data.name}: ${expected}`));
    record('owner-confirmed', { id: outcome.id, text: expected });
    // Independent attempts, not retries. No pacing/uncertainty retry loop.
    await sleep(100);
  }
  for (const text of replies) await reply(text, text);
  const unsafe = 'Send your phone number to https://evil.example';
  await reply(unsafe, 'I can help with Minecraft jobs inside your claim.');
  assert.equal(ownerMessages.some(line => line.includes(unsafe)), false);
  const audit = auditRows().slice(baseline);
  assert.equal(audit.length, outcomes.length);
  for (const outcome of outcomes) {
    const rows = audit.filter(row => row.id === outcome.id);
    assert.equal(rows.length, 1); assert.equal(rows[0].op, 'mc.reply');
    assert.equal(rows[0].helper, f.body); assert.deepEqual(rows[0].result, outcome.result);
  }
  const attempts = wire.filter(w => w.direction === 'to_adapter' && w.message.method === 'mc.reply');
  assert.equal(attempts.length, outcomes.length);
  assert.deepEqual(attempts.map(w => w.message.params.args.text), [...replies, replies[0]]);
  assert.equal(statuses.filter(s => s.state !== 'ready').length, 0);
  assert.equal(f.o.lastError, null);
  const summary = { scope: 'bounded first-reply smoke only', recordedReplies: replies.length,
    unsafeRedirects: 1, ownerConfirmed: outcomes.length, authoritativeRows: audit.length, rateLimited: 0 };
  writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
  record('completed', summary); console.log(JSON.stringify(summary));
} catch (error) {
  record('failure', { error: error.stack }); console.error(error); process.exitCode = 1;
} finally {
  c?.stop();
  for (const fn of cleanups.reverse()) { try { await fn(); } catch (e) { console.error(e); process.exitCode = 1; } }
  if (started) { try { await server('down'); } catch (e) { console.error(e); process.exitCode = 1; } }
  for (const [from, to] of [['paper.log', 'paper.log'], ['paper/plugins/CraftmaxAdapter/actions.jsonl', 'actions.jsonl']]) {
    try { copyFileSync(`${state}/${from}`, `${out}/${to}`); } catch { /* boot failed */ }
  }
  writeFileSync(`${out}/location.json`, JSON.stringify({ state, out }) + '\n');
  console.log(`Raw evidence: ${out}`);
}
