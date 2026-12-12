#!/usr/bin/env node
// Black-box consumer proof: no source checkout resolution or prepare hooks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, lstatSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'connector-consumer-'));
try {
  execFileSync(process.execPath, ['scripts/pack-connector.mjs', '--out', dir, '--version', '1.2.3-test'], { cwd: root, stdio: 'inherit' });
  const filename = 'craftmax-connector-1.2.3-test.tgz';
  const digest = createHash('sha256').update(readFileSync(path.join(dir, filename))).digest('hex');
  assert.equal(readFileSync(path.join(dir, filename + '.sha256'), 'utf8'), `${digest}  ${filename}\n`);
  writeFileSync(path.join(dir, 'package.json'), '{"private":true,"type":"module"}\n');
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', './' + filename], { cwd: dir, stdio: 'inherit' });
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    await import('craftmax-connector');
    await import('craftmax-connector/traces-shipper');
    await import('craftmax-connector/adapter-transport');
    const {registration} = await import('craftmax-connector/capability-catalog');
    for (const subpath of ['gateway', 'cogent']) {
      await assert.rejects(import('craftmax-connector/' + subpath), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
    }
    await assert.rejects(import('@softmax-universe/aide'), {code: 'ERR_MODULE_NOT_FOUND'});
    const hello = registration({routes:new Map()}, undefined, {liveSkills:true, factoryTickets:true});
    for (const name of ['mc_learn_route','mc_learn_composition','factory_ticket']) {
      if (!hello.actuators.some(actuator => actuator.name === name)) throw Error('missing skill actuator: '+name);
    }
    if (!hello.guide) throw Error('missing guide');
    if (!hello.sensors.some(sensor => sensor.name === 'mc_recipe')) throw Error('missing recipe sensor');
    if (!hello.guide.includes('Pull mc_recipe')) throw Error('missing recipe guide');
    console.log('native consumer imports PASS; legacy exports/dependency absent');
  `], { cwd: dir, stdio: 'inherit', timeout: 15_000 });
  execFileSync(process.execPath, ['--input-type=module', '-'], {
    cwd: dir, input: "await import('craftmax-connector'); console.log('stdin import PASS')\n",
    stdio: ['pipe', 'inherit', 'inherit'], timeout: 15_000,
  });
  const installed = path.join(dir, 'node_modules/craftmax-connector');
  assert.equal(lstatSync(path.join(installed, 'node_modules/@softmax/craftmax-client')).isSymbolicLink(), false);
  const manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8'));
  assert.equal(manifest.bin, undefined);
  assert.equal(manifest.dependencies['@softmax-universe/aide'], undefined);
  assert.equal(existsSync(path.join(installed, 'connector/gateway')), false);
  assert.equal(existsSync(path.join(dir, 'node_modules/.bin/craftmax-gateway')), false);
  console.log('pack/install/import/checksum/native-only manifest PASS');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
