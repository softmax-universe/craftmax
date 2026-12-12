import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

// Exercise the real launcher, without Java, downloads, or a Paper world. The fake
// Java uses real loopback listeners, and delays readiness until AFTER a probe.
const fakeJava = `#!${process.execPath}
import {createServer} from 'node:net';
import {appendFileSync} from 'node:fs';
const mode = process.env.READINESS_CASE;
const record = value => appendFileSync(process.env.READINESS_EVENTS, value + '\\n');
const enabled = () => { console.log('CraftmaxAdapter enabled'); record('enabled'); };
let triggered = false;
function afterProbe() {
  if (triggered) return;
  triggered = true;
  record('rcon-probed');
  setTimeout(() => {
    if (mode === 'delayed-log') enabled();
    else if (mode === 'delayed-endpoint') listen('ADAPTER_PORT');
    else { console.log('fixture child exited before readiness'); process.exit(0); }
  }, 1500);
}
function listen(name) {
  const server = createServer(socket => {
    socket.end();
    if (name === 'RCON_PORT') afterProbe();
  });
  server.on('error', error => { console.error(error); process.exit(2); });
  server.listen(Number(process.env[name]), '127.0.0.1', () => record(name + '-listening'));
}
record('started');
if (process.argv.includes('cli')) { listen('MC_PORT'); } else {
listen('PAPER_MC_PORT');
if (mode !== 'missing-rcon') listen('RCON_PORT');
if (mode !== 'delayed-endpoint' && mode !== 'missing-endpoint') listen('ADAPTER_PORT');
if (mode === 'delayed-endpoint' || mode === 'missing-rcon' || mode === 'missing-endpoint') enabled();
if (mode === 'missing-rcon') setTimeout(() => {
  console.log('fixture child exited before readiness'); process.exit(0);
}, 1500);
}
`;

async function harness(t, mode) {
  const dir = mkdtempSync(join(tmpdir(), 'craftmax-readiness-'));
  const state = join(dir, 'state');
  const events = join(dir, 'events');
  const java = join(dir, 'java.mjs');
  writeFileSync(events, '');
  writeFileSync(java, fakeJava, {mode: 0o755});
  writeFileSync(join(dir, 'paper.jar'), 'fixture');
  writeFileSync(join(dir, 'adapter.jar'), 'fixture');
  writeFileSync(join(dir, 'proxy.jar'), 'fixture');
  mkdirSync(state);
  // Reserve distinct ephemeral ports together, releasing only immediately before
  // launch. No fixed/shared ports or inherited endpoint overrides are used.
  const reservations = [];
  for (let i = 0; i < 4; i++) {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    reservations.push(server);
  }
  const ports = reservations.map(server => String(server.address().port));
  await Promise.all(reservations.map(server => new Promise(resolve => server.close(resolve))));
  const env = {
    PATH: process.env.PATH, HOME: dir, XDG_CACHE_HOME: join(dir, 'cache'),
    BIND: '127.0.0.1', MC_PORT: ports[0], RCON_PORT: ports[1], ADAPTER_PORT: ports[2], PAPER_MC_PORT: ports[3],
    JAVA: java, PAPER_JAR: join(dir, 'paper.jar'), PROXY_JAR: join(dir, 'proxy.jar'), ADAPTER_JAR: join(dir, 'adapter.jar'),
    CRAFTMAX_STATE: state, READINESS_CASE: mode, READINESS_EVENTS: events,
    PYTHONDONTWRITEBYTECODE: '1',
  };
  const child = spawn('bash', [new URL('../../demo/server.sh', import.meta.url).pathname, 'up'],
    {env, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
  const timer = setTimeout(killGroup, 8000);
  t.after(() => { clearTimeout(timer); killGroup(); rmSync(dir, {recursive: true, force: true}); });
  const [code, signal] = await once(child, 'close');
  clearTimeout(timer);
  assert.equal(signal, null, `launcher exceeded 8 s watchdog: ${stdout}${stderr}`);
  return {code, stdout, stderr, events: readFileSync(events, 'utf8'),
    log: readFileSync(join(state, 'paper.log'), 'utf8')};
}

for (const mode of ['delayed-log', 'delayed-endpoint']) {
  test(`server up waits for ${mode} after MC/RCON are listening`, {timeout: 12000}, async t => {
    const result = await harness(t, mode);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /^up: paper /m);
    assert.match(result.events, /rcon-probed/);
    assert.match(result.events, /enabled/);
    assert.match(result.events, /ADAPTER_PORT-listening/);
    if (mode === 'delayed-log') assert.ok(result.events.indexOf('enabled') > result.events.indexOf('rcon-probed'));
    else assert.ok(result.events.indexOf('ADAPTER_PORT-listening') > result.events.indexOf('rcon-probed'));
  });
}
for (const mode of ['missing-log', 'missing-rcon', 'missing-endpoint']) {
  test(`server up fails closed promptly when child exits with ${mode}`, {timeout: 12000}, async t => {
    const result = await harness(t, mode);
    assert.notEqual(result.code, 0, result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout, /^up:/m);
    assert.match(result.stderr, /paper exited early/);
    assert.match(result.stderr, /fixture child exited before readiness/);
    if (mode === 'missing-log') assert.doesNotMatch(result.log, /CraftmaxAdapter enabled/);
    else if (mode === 'missing-rcon') assert.doesNotMatch(result.events, /RCON_PORT-listening/);
    else assert.doesNotMatch(result.events, /ADAPTER_PORT-listening/);
  });
}
