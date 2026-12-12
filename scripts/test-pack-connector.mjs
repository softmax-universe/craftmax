#!/usr/bin/env node
// Black-box consumer proof: no source checkout resolution or prepare hooks.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, lstatSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'connector-consumer-'));
let child;
try {
  execFileSync(process.execPath, ['scripts/pack-connector.mjs', '--out', dir, '--version', '1.2.3-test'], { cwd: root, stdio: 'inherit' });
  const filename = 'craftmax-connector-1.2.3-test.tgz';
  const digest = createHash('sha256').update(readFileSync(path.join(dir, filename))).digest('hex');
  assert.equal(readFileSync(path.join(dir, filename + '.sha256'), 'utf8'), `${digest}  ${filename}\n`);
  writeFileSync(path.join(dir, 'package.json'), '{"private":true,"type":"module"}\n');
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', './' + filename], { cwd: dir, stdio: 'inherit' });
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    const gateway = await import('craftmax-connector/gateway');
    await import('craftmax-connector');
    const {registration} = await import('craftmax-connector/capability-catalog');
    await import('@softmax-universe/aide');
    const hello = registration({routes:new Map()}, undefined, {liveSkills:true, factoryTickets:true});
    for (const name of ['mc_learn_route','mc_learn_composition','factory_ticket']) {
      if (!hello.actuators.some(actuator => actuator.name === name)) throw Error('missing skill actuator: '+name);
    }
    if (!gateway.Gateway || !hello.guide) throw Error('missing exports');
    if (!hello.sensors.some(sensor => sensor.name === 'mc_recipe')) throw Error('missing recipe sensor');
    if (!hello.guide.includes('Pull mc_recipe')) throw Error('missing recipe guide');
    console.log('consumer imports PASS (no gateway listeners started)');
  `], { cwd: dir, stdio: 'inherit', timeout: 15_000 });
  execFileSync(process.execPath, ['--input-type=module', '-'], {
    cwd: dir, input: "await import('craftmax-connector/gateway'); console.log('stdin import PASS')\n",
    stdio: ['pipe', 'inherit', 'inherit'], timeout: 15_000,
  });
  assert.equal(lstatSync(path.join(dir, 'node_modules/craftmax-connector/node_modules/@softmax/craftmax-client')).isSymbolicLink(), false);
  const adapter = path.join(dir, 'adapter');
  mkdirSync(adapter);
  writeFileSync(path.join(adapter, 'adapter.token'), 'offline-test-token\n', { mode: 0o600 });
  writeFileSync(path.join(adapter, 'player-key'), 'offline-test-player-key', { mode: 0o600 });
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  child = spawn(path.join(dir, 'node_modules/.bin/craftmax-gateway'), [], {
    cwd: dir,
    env: { ...process.env, CRAFTMAX_LISTEN: `127.0.0.1:${port}`, CRAFTMAX_ADAPTER_DIR: adapter,
      CRAFTMAX_ADAPTER_URL: 'ws://127.0.0.1:1', CRAFTMAX_LINKS: path.join(dir, 'links.json'),
      CRAFTMAX_TEXT_LEDGER: path.join(dir, 'text-ledger'), SOFTMAX_API: 'http://127.0.0.1:1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  let health;
  for (let n = 0; n < 100; n++) {
    if (child.exitCode !== null) throw Error(`gateway exited: ${output}`);
    try { health = await (await fetch(`http://127.0.0.1:${port}/healthz`)).json(); break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.deepEqual(health, { adapter_connected: false, helpers: 0, links: 0, connected: 0 });
  const response = await fetch(`http://127.0.0.1:${port}/v1/link`, { method: 'PUT', headers: {'content-type':'application/json'}, body: '{"player":"Alice"}' });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'invalid_token' });
  const exit = once(child, 'exit');
  child.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
  console.log('pack/install/import/checksum/bin health + bad bearer PASS');
} finally {
  if (child && child.exitCode === null) { const exit = once(child, 'exit'); child.kill('SIGKILL'); await exit; }
  rmSync(dir, { recursive: true, force: true });
}
