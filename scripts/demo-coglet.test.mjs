import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { preflight, schemaParity } from './demo-coglet-preflight.mjs';
import { demoOwner } from './demo-coglet-owner.mjs';
import { createHmac } from 'node:crypto';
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
  const result = spawnSync('bash', ['scripts/demo-coglet.sh', '--preflight'], { env: { ...process.env, OPENAI_API_KEY: '' }, encoding: 'utf8' });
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
  const selection = source.slice(source.indexOf('if [[ "${1:-}" == --smoke ||'), source.indexOf('export BIND='));
  for (const [arg, env, expected] of [['', {}, 'populated'], ['--smoke', {}, 'flat'], ['', { CI: 'true' }, 'flat'],
    ['', { CRAFTMAX_SERVER_ADAPTER: 'paper' }, 'flat'], ['--smoke', { CRAFTMAX_WORLD_PRESET: 'populated' }, 'populated']]) {
    const result = spawnSync('bash', ['-c', `${selection}\necho "$CRAFTMAX_WORLD_PRESET"`, 'test', arg],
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
