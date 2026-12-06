// Real wall-clock hour, real Paper; authored recorded replies only. No clock seam.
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
const state = mkdtempSync(resolve(tmpdir(), 'connector-hour-'));
const out = resolve(process.env.CRAFTMAX_HOUR_OUT ?? `${state}/evidence`);
mkdirSync(out, { recursive: true });
Object.assign(process.env, { CRAFTMAX_STATE: state, BIND: '127.0.0.1', MC_HOST: '127.0.0.1',
  MC_PORT: '29665', RCON_PORT: '29675', ADAPTER_PORT: '29685',
  SERVER_NAME: 'connector-hour', JAVA_TOOL_OPTIONS: '-XX:ActiveProcessorCount=2', PAPER_XMX: '2G' });
const stamp = () => ({ at: new Date().toISOString(), ms: performance.now() });
const record = (kind, data = {}) => appendFileSync(`${out}/events.jsonl`, JSON.stringify({ ...stamp(), kind, ...data }) + '\n');
const hash = p => createHash('sha256').update(readFileSync(`${root}/${p}`)).digest('hex');
const paths = ['connector/paper/hour.mjs', 'connector/paper/hour-connector.mjs', 'connector/paper/hour-replies.json', 'connector/index.mjs',
  'demo/server.sh', 'spec/v0.1/reference-limits.json'];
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
    node: process.version, clock: 'performance.now(), no override', durationSeconds: 3600,
    sourceHashes: Object.fromEntries(paths.map(p => [p, hash(p)])),
    adapterJarSha256: hash('adapter/build/libs/craftmax-adapter.jar') });
  // Never stop another worker's fixture if boot refuses an occupied port.
  await server('up'); started = true;
  const deployedJar = createHash('sha256').update(readFileSync(`${state}/paper/plugins/craftmax-adapter.jar`)).digest('hex');
  assert.equal(deployedJar, hash('adapter/build/libs/craftmax-adapter.jar'), 'executed jar matches recorded build');
  writeFileSync(`${out}/deployment.json`, JSON.stringify({ deployedJarSha256: deployedJar, checkedAt: new Date().toISOString() }) + '\n');
  process.env.ADAPTER_TOKEN_FILE = `${state}/adapter.token`;
  process.env.RCON_PASSWORD = readFileSync(`${state}/rcon.secret`, 'utf8').trim();
  f = await fixture({ after: fn => cleanups.push(fn) });
  f.c.close(); await f.c.whenClosed();
  const statuses = [], wire = [];
  c = recordedHourConnector({ ledgerRoot: `${state}/text-safety`, body: f.body,
    owner: f.data.owner.player, ownerOnline: () => !f.o.bot._client.ended, servers: [{ id: 'hour', url: 'ws://127.0.0.1:29685',
    token: readFileSync(`${state}/adapter.token`, 'utf8').trim() }],
    log: entry => { const row = { ...stamp(), ...entry }; wire.push(row); record('wire', row); } });
  c.on('status', entry => { statuses.push(entry); record('status', { entry }); });
  const ownerMessages = [];
  f.o.bot.on('messagestr', text => { ownerMessages.push(text); record('owner-message', { text }); });
  c.start(); await until(() => c.routes.has(f.body));
  const hello = wire.find(w => w.direction === 'to_runtime' && w.message.result?.limits)?.message.result;
  assert.ok(hello?.limits?.actions_per_s_body);
  const generation = c.health()[0].generation;
  record('begin', { body: f.body, generation, limits: hello.limits });
  const begin = performance.now(); let iterations = 0, replyIndex = 0;
  const counts = { adapter: 0, paced: 0, replies: 0, queries: 0 };
  async function act(method, args) {
    const outcome = await c.act(method, f.body, args);
    record('outcome', { method, outcome });
    if (outcome.source === 'local' && outcome.result.code === 'paced') counts.paced++;
    else {
      assert.equal(outcome.source, 'adapter', JSON.stringify(outcome));
      assert.equal(outcome.result.code, method === 'mc.reply' ? 'shown' : 'queried', JSON.stringify(outcome));
      counts.adapter++; counts[method === 'mc.reply' ? 'replies' : 'queries']++;
    }
    return outcome;
  }
  // Fixed wall cadence supplies attempts; only Connector negotiates admission.
  // Paired concurrent queries intentionally exercise immediate local refusal.
  // This is one helper, not a multi-helper capacity or model-throughput claim.
  while (performance.now() - begin < 3600000) {
    assert.equal(c.health()[0].generation, generation, 'no reconnect during measured hour');
    if (iterations % 600 === 0) {
      const text = replies[replyIndex++ % replies.length];
      const observedBefore = ownerMessages.length;
      const response = await act('mc.reply', { text });
      if (response.source === 'adapter') {
        assert.equal(response.result.evidence.shown, text);
        await until(() => ownerMessages.slice(observedBefore).some(line => line.endsWith(`: ${text}`)));
      }
    } else await Promise.all([act('mc.query', { what: 'inventory' }), act('mc.query', { what: 'inventory' })]);
    iterations++;
    // No catch-up bursts after lag and no accelerated clock.
    await sleep(100);
    if (iterations % 600 === 0) record('progress', { elapsedMs: performance.now() - begin, ...counts });
  }
  await sleep(100);
  const terminal = await act('mc.query', { what: 'inventory' });
  assert.equal(terminal.source, 'adapter');
  record('end', { body: f.body, generation, elapsedMs: performance.now() - begin, ...counts });
  assert.equal(c.health()[0].generation, generation);
  assert.equal(statuses.filter(s => s.state === 'protocol-failure').length, 0);
  c.stop(); c = null;
  copyFileSync(`${state}/paper/plugins/CraftmaxAdapter/actions.jsonl`, `${out}/actions.jsonl`);
  record('completed');
} catch (error) {
  record('failure', { error: error.stack }); console.error(error); process.exitCode = 1;
} finally {
  c?.stop();
  for (const fn of cleanups.reverse()) { try { await fn(); } catch (e) { console.error(e); process.exitCode = 1; } }
  if (started) { try { await server('down'); } catch (e) { console.error(e); process.exitCode = 1; } }
  try { copyFileSync(`${state}/paper.log`, `${out}/paper.log`); } catch { /* boot failed */ }
  writeFileSync(`${out}/location.json`, JSON.stringify({ state, out }) + '\n');
  console.log(`Raw evidence: ${out}`);
}
