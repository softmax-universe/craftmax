import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { preflight, schemaParity } from './demo-coglet-preflight.mjs';
import { demoOwner } from './demo-coglet-owner.mjs';
import { createHmac } from 'node:crypto';
// Executes the actual launcher with disposable process fixtures, not a real world/native runtime.
test('launcher owns daemon bootstrap, health gating, UI environment and teardown in both modes', async () => {
  const execute = promisify(execFile);
  for (const mode of ['', '--smoke', 'init-failure', 'daemon-failure', 'smoke-failure', 'deck-failure', 'paired-daemon-crash', 'auto-paired-daemon-crash', 'isolated-smoke', 'paired-pending-daemon-crash', 'paired-bridge-crash', 'paper-deck-failure']) {
    const dir = mkdtempSync(join(tmpdir(), 'demo-daemon-'));
    const put = (path, text) => {
      const file = join(dir, path);
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, text, { mode: 0o755 });
    };
    put('scripts/demo-coglet.sh', readFileSync('scripts/demo-coglet.sh', 'utf8'));
    put('scripts/softmax-pip.mjs', readFileSync('scripts/softmax-pip.mjs', 'utf8'));
    put('scripts/demo-coglet-preflight.mjs', '');
    put('scripts/demo-coglet-owner.mjs', 'console.log("p_test");');
    put('adapter/gradlew', '#!/usr/bin/env bash\nexit 0\n');
    put('scripts/demo-coglet-setup.mjs', '');
    put('demo/jdk.sh', '#!/usr/bin/env bash\necho /unused/jdk\n');
    put('adapter/fabric/gradlew', '#!/usr/bin/env bash\nexit 0\n');
    put('demo/fabric-server.sh', `#!/usr/bin/env bash
case "$1" in
  up|down) echo "server-$1" >> "$TEST_EVENTS" ;;
  env) printf 'export ADAPTER_PORT=29880 ADAPTER_TOKEN_FILE=%q MC_PORT=29865\\n' "$TEST_TOKEN" ;;
esac
`);
    put('demo/server.sh', readFileSync(join(dir, 'demo/fabric-server.sh'), 'utf8'));
    put('companion', `#!/usr/bin/env node
import { appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
const log = value => appendFileSync(process.env.TEST_EVENTS, JSON.stringify(value) + '\\n');
const args = process.argv.slice(2);
log({ args, fabric: process.env.CRAFTMAX_FABRIC_URL, token: process.env.ADAPTER_TOKEN_FILE });
if (args[0] === '--init') {
  if (process.env.TEST_MODE === 'init-failure') process.exit(7);
  if (args[1] !== '--approve-bootstrap' || existsSync(args[2])) process.exit(8);
  mkdirSync(args[2]);
} else {
  if (!existsSync(args[1])) process.exit(9);
  if (process.env.TEST_MODE === 'daemon-failure') process.exit(10);
  const [host, port] = args[2].split(':');
  let healthy = false;
  const server = createServer((req, res) => {
    log({ health: req.url, healthy });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, result: { pid: process.pid, state: healthy ? 'ready' : 'starting' } }));
    healthy = true;
  }).listen(Number(port), host);
  process.on('SIGTERM', () => { log({ stopped: process.pid }); server.close(() => process.exit(0)); });
}
`);
    // .mjs is unnecessary for this executable; Node detects module syntax on supported Node22+.
    put('examples/flightdeck/run.mjs', `import { appendFileSync } from 'node:fs';
const response = await fetch(process.env.COGLET_DAEMON_URL + '/health');
const health = await response.json();
if (health.result.state !== 'ready') process.exit(11);
appendFileSync(process.env.TEST_EVENTS, JSON.stringify({ deck: process.env.COGLET_DAEMON_URL, pid: health.result.pid }) + '\\n');
if (process.env.TEST_MODE.endsWith('deck-failure')) process.exit(17);
export async function launch() {
  return { origin: 'http://127.0.0.1:' + process.env.COMMAND_DECK_PORT,
    close: async () => appendFileSync(process.env.TEST_EVENTS, JSON.stringify({ deckClosed: true }) + '\\n') };
}
`);
    put('bridge', `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const log = row => appendFileSync(process.env.TEST_EVENTS, JSON.stringify(row) + '\\n');
log({ bridge: process.pid, args: process.argv.slice(2) });
if (!process.env.TEST_MODE.includes('pending')) console.log(JSON.stringify({ hub: 'a'.repeat(64), device: process.env.SOFTMAX_DEVICE_ID, addresses: ['127.0.0.1:12345'] }));
setTimeout(() => {
  const rows = readFileSync(process.env.TEST_EVENTS, 'utf8').split('\\n');
  const deck = JSON.parse(rows.find(row => row.includes('"deck":')));
  if (process.env.TEST_MODE === 'paired-bridge-crash') process.exit(23);
  process.kill(deck.pid, 'SIGTERM');
}, 150);
const timer = setInterval(() => {}, 1000);
process.on('SIGTERM', () => { log({ bridgeStopped: process.pid }); clearInterval(timer); });
`);
    put('scripts/smoke-coglet-demo.mjs', `import { readFileSync } from 'node:fs';
if (!process.env.COGLET_DAEMON_URL) process.exit(12);
const deadline = Date.now() + 5000;
while (!readFileSync(process.env.TEST_EVENTS, 'utf8').includes('"deck":')) {
  if (Date.now() > deadline) process.exit(14);
  await new Promise(r => setTimeout(r, 10));
}
process.exit(process.env.TEST_MODE === 'smoke-failure' ? 13 : 0);`);
    try {
      // Reserve a free test port; the owned child must serve its own PID before UI launch.
      const { createServer } = await import('node:net');
      const reservation = createServer();
      await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
      const port = reservation.address().port;
      await new Promise(resolve => reservation.close(resolve));
      const events = join(dir, 'events');
      let status = 0;
      let output = '';
      try {
        const result = await execute('bash', ['scripts/demo-coglet.sh', ...(mode.includes('smoke') ? ['--smoke'] : []), ...(mode === 'isolated-smoke' ? ['--isolated'] : []), ...(mode === 'paired-daemon-crash' ? ['--with-softmax'] : [])], {
          cwd: dir, timeout: 10_000, env: { ...process.env,
            CRAFTMAX_WORLD_PRESET: 'flat', CRAFTMAX_DEMO_ROOT: join(dir, 'runs'), COGLET_BIN: join(dir, 'companion'),
            CRAFTMAX_SERVER_ADAPTER: mode.startsWith('paper') ? 'paper' : 'fabric', FABRIC_MC_PORT: '31001', PAPER_MC_PORT: '31002',
            SOFTMAX_DEVICE_ID: mode.includes('paired') ? 'b'.repeat(64) : '', SOFTMAX_BRIDGE_BIN: mode.includes('paired') ? join(dir, 'bridge') : '',
            COGLET_DAEMON_PORT: String(port), TEST_EVENTS: events, TEST_TOKEN: join(dir, 'adapter.token'), TEST_MODE: mode },
        });
        output = result.stdout;
      } catch (error) { status = error.code; output = error.stdout; }
      assert.equal(status, mode === 'init-failure' ? 7 : mode === 'daemon-failure' ? 1 : mode === 'smoke-failure' ? 13 : mode.endsWith('deck-failure') ? 17 : mode.includes('daemon-crash') || mode === 'paired-bridge-crash' ? 1 : 0);
      if (!mode.includes('smoke') && !['init-failure', 'daemon-failure'].includes(mode)) {
        assert.ok(output.includes(`Join Minecraft at 127.0.0.1:${mode.startsWith('paper') ? 31002 : 31001} (native)`));
      }
      const lines = readFileSync(events, 'utf8').trim().split('\n');
      assert.equal(lines[0], 'server-up');
      assert.equal(lines.at(-1), 'server-down');
      const rows = lines.slice(1, -1).map(line => JSON.parse(line));
      assert.equal(rows[0].args[0], '--init');
      assert.equal(rows[0].fabric, 'ws://127.0.0.1:29880');
      assert.equal(rows[0].token, join(dir, 'adapter.token'));
      if (!['init-failure', 'daemon-failure'].includes(mode)) {
        assert.deepEqual(rows[1].args, ['--daemon', rows[0].args[2], `127.0.0.1:${port}`]);
        const ui = rows.findIndex(row => row.deck);
        assert.ok(ui > 1);
        assert.equal(rows[ui].deck, `http://127.0.0.1:${port}`);
        assert.ok(rows.slice(0, ui).some(row => row.health === '/health' && !row.healthy), 'waits through non-ready health');
        assert.ok(rows.some(row => row.stopped === rows[ui].pid));
        assert.equal(rows.filter(row => row.deck).length, 1, 'only one Flightdeck listener');
        if (mode.includes('paired')) {
          const bridge = rows.find(row => row.bridge);
          assert.equal(bridge.args[0], 'b'.repeat(64));
          assert.match(bridge.args[1], /^http:\/\/127\.0\.0\.1:/);
          if (mode !== 'paired-bridge-crash') assert.ok(rows.some(row => row.bridgeStopped === bridge.bridge));
          if (!mode.includes('pending')) assert.ok(rows.some(row => row.deckClosed));
          assert.throws(() => process.kill(bridge.bridge, 0), { code: 'ESRCH' });
        }
        assert.throws(() => process.kill(rows[ui].pid, 0), { code: 'ESRCH' });
        await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));
      } else {
        assert.ok(!rows.some(row => row.deck), 'never launches UI after native startup failure');
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('offline owner derivation matches Java offline UUID and adapter lengths', () => {
  const key = Buffer.alloc(32, 7);
  // Java UUID.nameUUIDFromBytes for OfflinePlayer:Notch.
  const hash = createHmac('sha256', key).update('b50ad385-829d-3141-a216-7e7d7539ba7f').digest('hex');
  assert.equal(demoOwner('Notch', key, 'paper'), 'p_' + hash);
  assert.equal(demoOwner('Notch', key, 'fabric'), 'p_' + hash.slice(0, 32));
  assert.throws(() => demoOwner('bad name', key, 'fabric'), /Invalid/);
});
test('Fabric fixture env overrides inherited Paper selection before owner derivation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-owner-env-'));
  const key = Buffer.alloc(32, 7);
  try {
    writeFileSync(join(dir, '.fabric-fixture'), 'craftmax disposable Fabric fixture v1\n');
    writeFileSync(join(dir, 'rcon.secret'), 'local-test-only');
    const config = join(dir, 'fabric/config/craftmax');
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, 'player-key'), key);
    // Exercise the same env -> owner subprocess boundary used by the train harness.
    for (const inherited of [undefined, 'fabric', 'paper']) {
      const env = { ...process.env, CRAFTMAX_STATE: dir, CRAFTMAX_PLAYER: 'Notch' };
      delete env.CRAFTMAX_SERVER_ADAPTER;
      if (inherited) env.CRAFTMAX_SERVER_ADAPTER = inherited;
      const result = spawnSync('bash', ['-c',
        'set -euo pipefail; exports=$(python3 demo/fabric-server.py env); eval "$exports"; node scripts/demo-coglet-owner.mjs'], {
        env, encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), demoOwner('Notch', key, 'fabric'));
    }
    assert.deepEqual(readFileSync(join(config, 'player-key')), key, 'existing adapter key is untouched');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('missing inference/voice credentials fail before SDK or native initialization', async () => {
  await assert.rejects(preflight({}), /OPENAI_API_KEY/);
  const result = spawnSync('bash', ['scripts/demo-coglet.sh', '--preflight'], {
    env: { ...process.env, OPENAI_API_KEY: '', OPENROUTER_API_KEY: '', CRAFTMAX_MODEL_KEY: '' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1); assert.match(result.stderr, /OPENAI_API_KEY/);
});
test('schema preflight rejects changed, extra and missing installed files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-parity-'));
  try {
    const spec = join(dir, 'source'), installed = join(dir, 'installed');
    mkdirSync(spec); mkdirSync(installed);
    writeFileSync(join(spec, 'a.json'), '{"v":1}');
    assert.throws(() => schemaParity(spec, installed), /schema parity/);
    writeFileSync(join(installed, 'a.json'), '{ "v": 1 }');
    schemaParity(spec, installed);
    writeFileSync(join(installed, 'a.json'), '{"v":2}');
    assert.throws(() => schemaParity(spec, installed), /schema parity/);
    writeFileSync(join(installed, 'a.json'), '{"v":1}');
    writeFileSync(join(installed, 'extra.json'), '{}');
    assert.throws(() => schemaParity(spec, installed), /schema parity/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('creative-sandbox demo classifies the owner adult and locks creative day/clear world', async () => {
  const { setupCommands, setupDemo } = await import('./demo-coglet-setup.mjs');
  assert.deepEqual(setupCommands('Notch', 'fabric'), ['helper class Notch adult', 'defaultgamemode creative', 'time set 6000', 'weather clear',
    'gamerule advance_time false', 'gamerule advance_weather false']);
  assert.deepEqual(setupCommands('Notch', 'paper').slice(-2), ['gamerule doDaylightCycle false', 'gamerule doWeatherCycle false']);
  assert.throws(() => setupCommands('bad name'), /Invalid/);
  assert.throws(() => setupCommands('Notch', 'bedrock'), /adapter/);
  const ran = []; let closed = false, options;
  const commands = await setupDemo({ CRAFTMAX_PLAYER: 'Notch', RCON_PORT: '25875', RCON_PASSWORD: 'pw' }, async o => {
    options = o; return { run: async c => { ran.push(c); return ''; }, close: () => { closed = true; } };
  });
  assert.deepEqual(ran, commands); assert.equal(closed, true);
  assert.deepEqual(options, { host: '127.0.0.1', port: 25875, password: 'pw' });
  const script = readFileSync('scripts/demo-coglet.sh', 'utf8');
  assert.ok(script.indexOf('demo-coglet-owner.mjs') < script.indexOf('demo-coglet-setup.mjs'));
  assert.ok(script.indexOf('demo-coglet-setup.mjs') < script.indexOf('examples/flightdeck/run.mjs'));
  assert.match(script, /demo-coglet-setup\.mjs --join &/);
  assert.ok(script.includes('CRAFTMAX_AWAY_WORK="${CRAFTMAX_AWAY_WORK:-on}"'));
});
test('demo waits for the owner, then sets creative and auto-spawns Pip without manual /helper commands', async () => {
  const { joinCommands, onJoinDemo } = await import('./demo-coglet-setup.mjs');
  assert.deepEqual(joinCommands('Notch'), ['gamemode creative Notch', 'execute as Notch at Notch run helper claim',
    'helper class Notch adult', 'execute as Notch at Notch run helper away on', 'execute as Notch at Notch run helper spawn Pip']);
  const ran = []; let lists = 0, closed = false;
  const results = await onJoinDemo({ CRAFTMAX_PLAYER: 'Notch', RCON_PORT: '1', RCON_PASSWORD: 'pw' }, {
    wait: async () => {}, connect: async () => ({ close: () => { closed = true; }, run: async c => {
      ran.push(c);
      if (c === 'list') return ++lists < 3 ? 'There are 1 of a max of 20 players online: Other' : 'There are 2 of a max of 20 players online: Other, Notch';
      if (c.endsWith('helper claim')) throw Error('already claimed'); // failures are tolerated
      return 'ok';
    } }) });
  assert.equal(lists, 3); assert.equal(closed, true);
  assert.deepEqual(ran.slice(3), joinCommands('Notch'));
  assert.equal(results.length, 5);
  for (const away of ['on', 'off']) {
    const commands = joinCommands('Notch', 'Pip', away);
    const spawn = commands.findIndex(c => c.endsWith('helper spawn Pip'));
    assert.equal(commands.filter(c => c === 'helper class Notch adult').length, 1);
    assert.ok(commands.indexOf('helper class Notch adult') < spawn);
    assert.ok(commands.findIndex(c => c.endsWith(`helper away ${away}`)) < spawn);
    assert.equal(spawn, commands.length - 1, 'no post-spawn metadata reannouncement');
  }
  assert.throws(() => joinCommands('Notch', 'Pip', 'invalid'), /Invalid away/);
  const never = await onJoinDemo({ CRAFTMAX_PLAYER: 'Notch' }, { attempts: 2, wait: async () => {},
    connect: async () => ({ close() {}, run: async () => 'There are 0 of a max of 20 players online: ' }) });
  assert.equal(never, null);
});
test('populated and snapshot joins place safely before claim/spawn, without world edits', async () => {
  const { onJoinDemo } = await import('./demo-coglet-setup.mjs');
  for (const settings of [{ CRAFTMAX_WORLD_PRESET: 'populated' }, { CRAFTMAX_WORLD_SNAPSHOT: '/backup/world', CRAFTMAX_WORLD_PRESET: 'flat' }]) {
    const ran = []; let closed = false;
    await onJoinDemo({ CRAFTMAX_PLAYER: 'Notch', ...settings }, { connect: async () => ({
      close: () => { closed = true; }, run: async c => {
        ran.push(c);
        if (c === 'list') return 'Players: Notch';
        if (c.includes('if block')) return 'Seed: [8624896]';
        if (c.endsWith('helper spawn Pip')) return 'helper: spawned [AI] Pip';
        return c.includes('spreadplayers') ? 'Spread 1 entity/entities around 12.0, 34.0 with an average distance of 0.00 block(s) apart' : 'ok';
      }
    }) });
    assert.equal(closed, true);
    assert.equal(ran[1], 'execute at Notch run spreadplayers ~ ~ 0 32 false Notch');
    assert.ok(ran.findIndex(c => c.includes('spreadplayers')) < ran.findIndex(c => c.endsWith('helper claim')));
    assert.ok(ran.every(c => !/setblock|fill |setworldspawn|tp .*64/.test(c)));
  }
  const ran = []; let closed = false;
  await assert.rejects(onJoinDemo({ CRAFTMAX_PLAYER: 'Notch', CRAFTMAX_WORLD_PRESET: 'populated' }, {
    connect: async () => ({ close: () => { closed = true; }, run: async c => {
      ran.push(c); return c === 'list' ? 'Players: Notch' : 'Could not spread players';
    } })
  }), /Safe surface placement failed/);
  assert.equal(closed, true);
  assert.ok(!ran.some(c => c.endsWith('helper claim') || c.endsWith('helper spawn Pip')));
});

test('nonflat helper clearance rejects obstructions without editing them or hiding spawn refusal', async () => {
  const { onJoinDemo } = await import('./demo-coglet-setup.mjs');
  for (const blocked of [true, false]) {
    const ran = [];
    await assert.rejects(onJoinDemo({ CRAFTMAX_PLAYER: 'Notch', CRAFTMAX_WORLD_PRESET: 'populated' }, {
      connect: async () => ({ close() {}, run: async c => {
        ran.push(c);
        if (c === 'list') return 'Players: Notch';
        if (c.includes('spreadplayers')) return 'Spread 1 entity/entities around 0, 0';
        if (c.includes('if block')) return blocked ? '' : 'Seed: [1]';
        if (c.endsWith('helper spawn Pip')) return 'helper: spawn obstructed';
        return 'ok';
      } })
    }), blocked ? /No clear helper spawn/ : /Helper creation failed/);
    const checks = ran.filter(c => c.includes('if block'));
    assert.equal(checks.length, blocked ? 8 : 1);
    assert.ok(checks[0].includes('if block ~1 ~1 ~0 minecraft:air'));
    assert.ok(checks[0].includes('if block ~2 ~3 ~1 minecraft:air'));
    assert.equal(ran.filter(c => c.endsWith('helper spawn Pip')).length, blocked ? 0 : 1);
    assert.ok(ran.every(c => !/setblock|fill /.test(c)));
  }
});

test('launcher world defaults keep smoke, CI and Paper flat, and respect explicit selection', () => {
  const source = readFileSync('scripts/demo-coglet.sh', 'utf8');
  const selection = source.slice(source.indexOf('if [[ "$smoke" == 1 ||'), source.indexOf('export BIND='));
  for (const [arg, env, expected] of [['', {}, 'populated'], ['--smoke', {}, 'flat'], ['', { CI: 'true' }, 'flat'],
    ['', { CRAFTMAX_SERVER_ADAPTER: 'paper' }, 'flat'], ['--smoke', { CRAFTMAX_WORLD_PRESET: 'populated' }, 'populated']]) {
    const result = spawnSync('bash', ['-c', `smoke=0; [[ "$1" != --smoke ]] || smoke=1; ${selection}\necho "$CRAFTMAX_WORLD_PRESET"`, 'test', arg],
      { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout.trim(), expected);
  }
});

test('creative-sandbox fixture keeps claims off by default', () => {
  const py = readFileSync('demo/fabric-server.py', 'utf8');
  assert.match(py, /claims = 'false' if creative else 'true'/);
  assert.match(py, /enforce-claims=\{claims\}/);
});

test('demo launcher defaults to eight helpers per player but respects an explicit cap', () => {
  const src = readFileSync('scripts/demo-coglet.sh', 'utf8');
  assert.match(src, /export CRAFTMAX_MAX_HELPERS_PER_OWNER="\$\{CRAFTMAX_MAX_HELPERS_PER_OWNER:-8\}"/);
  assert.ok(src.indexOf('CRAFTMAX_MAX_HELPERS_PER_OWNER') < src.indexOf('bash "$SERVER" up'), 'cap exported before server start');
  const run = env => spawnSync('bash', ['-c', 'set -euo pipefail; eval "$(grep "^export CRAFTMAX_MAX_HELPERS_PER_OWNER" scripts/demo-coglet.sh)"; echo "$CRAFTMAX_MAX_HELPERS_PER_OWNER"'],
    { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' }).stdout.trim();
  assert.equal(run({}), '8');
  assert.equal(run({ CRAFTMAX_MAX_HELPERS_PER_OWNER: '1' }), '1');
});
// Stop at preflight: proves the actual parser/allocator runs before any build or server.
test('composed flags allocate distinct ports before preflight for Fabric and Paper', async () => {
  const execute = promisify(execFile);
  const { createServer } = await import('node:net');
  const dir = mkdtempSync(join(tmpdir(), 'demo-ports-'));
  const pin = createServer();
  await new Promise(resolve => pin.listen(0, '127.0.0.1', resolve));
  const port = String(pin.address().port);
  try {
    mkdirSync(join(dir, 'scripts'));
    writeFileSync(join(dir, 'scripts/demo-coglet.sh'), readFileSync('scripts/demo-coglet.sh'));
    writeFileSync(join(dir, 'scripts/demo-coglet-preflight.mjs'), `
      import { createServer } from 'node:net';
      const keys = ['COMMAND_DECK_PORT', 'COGLET_DAEMON_PORT', 'MC_PORT',
        process.env.CRAFTMAX_SERVER_ADAPTER === 'paper' ? 'PAPER_MC_PORT' : 'FABRIC_MC_PORT', 'RCON_PORT', 'ADAPTER_PORT'];
      const values = Object.fromEntries(keys.map(k => [k, process.env[k]]));
      const servers = [];
      for (const value of Object.values(values)) {
        const server = createServer(); servers.push(server);
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(+value, '127.0.0.1', resolve); });
      }
      console.log(JSON.stringify(values));
      for (const server of servers) await new Promise(resolve => server.close(resolve));
    `);
    const env = { ...process.env, SOFTMAX_DEVICE_ID: '', SOFTMAX_BRIDGE_BIN: '' };
    for (const key of ['COMMAND_DECK_PORT', 'COGLET_DAEMON_PORT', 'MC_PORT', 'FABRIC_MC_PORT', 'PAPER_MC_PORT', 'RCON_PORT', 'ADAPTER_PORT']) delete env[key];
    for (const adapter of ['fabric', 'paper']) {
      for (const args of [['--isolated', '--smoke'], ['--smoke', '--isolated'], ['--smoke'], ['--isolated']]) {
        const { stdout } = await execute('bash', ['scripts/demo-coglet.sh', ...args, '--preflight'], { cwd: dir, env: { ...env, CRAFTMAX_SERVER_ADAPTER: adapter } });
        const ports = Object.values(JSON.parse(stdout));
        assert.equal(new Set(ports).size, 6);
        assert.ok(ports.every(p => +p >= 1024 && +p <= 65535));
      }
    }
    await new Promise(resolve => pin.close(resolve));
    const pinned = await execute('bash', ['scripts/demo-coglet.sh', '--preflight', '--isolated'], { cwd: dir, env: { ...env, MC_PORT: port } });
    assert.equal(JSON.parse(pinned.stdout).MC_PORT, port);
    for (const pins of [{ MC_PORT: '0' }, { MC_PORT: '1023' }, { MC_PORT: port, RCON_PORT: port }]) {
      await assert.rejects(execute('bash', ['scripts/demo-coglet.sh', '--isolated', '--preflight'], { cwd: dir, env: { ...env, ...pins } }), error => error.code === 2);
    }
    await new Promise(resolve => pin.listen(+port, '127.0.0.1', resolve));
    await assert.rejects(execute('bash', ['scripts/demo-coglet.sh', '--isolated', '--preflight'], { cwd: dir, env: { ...env, MC_PORT: port } }), /Demo port allocation/);
    for (const args of [['--isolated', '--help'], ['--smoke', '--help']]) {
      const { stdout } = await execute('bash', ['scripts/demo-coglet.sh', ...args], { cwd: dir, env });
      assert.match(stdout, /Usage:/);
    }
    await assert.rejects(execute('bash', ['scripts/demo-coglet.sh', '--isolated', '--bogus'], { cwd: dir, env }), /Unknown argument/);
    for (const settings of [{}, { SOFTMAX_DEVICE_ID: 'x'.repeat(64) }, { SOFTMAX_DEVICE_ID: 'a'.repeat(64), SOFTMAX_BRIDGE_BIN: join(dir, 'scripts/demo-coglet.sh') }]) {
      await assert.rejects(execute('bash', ['scripts/demo-coglet.sh', '--with-softmax', '--preflight'], { cwd: dir, env: { ...env, ...settings } }), error => error.code === 2 && /SOFTMAX_/.test(error.stderr));
    }
    // Smoke never starts or validates the optional interactive presentation bridge.
    await execute('bash', ['scripts/demo-coglet.sh', '--with-softmax', '--smoke', '--preflight'], { cwd: dir, env });
  } finally {
    if (pin.listening) await new Promise(resolve => pin.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
