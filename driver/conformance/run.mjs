#!/usr/bin/env node
// Runs the conformance suites against a live adapter.
//   npm run conformance -- [--config conformance/config.demo.json] [--suite connection ...]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { FaultProxy } from '../src/faultproxy.mjs';
import { endpointConfig } from '../src/client.mjs';
import { childEnvironment } from '../kit/environment.mjs';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Implemented suites are default gates; explicitly requested missing suites fail closed.
import { SUITES, loadSuitePlan, formatSuitePlan } from './suite-policy.mjs';
export { SUITES } from './suite-policy.mjs';

const args = process.argv.slice(2);
let config = join(here, 'config.demo.json');
const only = [];
let transparent = false, planOnly = false;
let testNamePattern;
let transport;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--config') config = resolve(args[++i]);
  else if (args[i] === '--suite') only.push(args[++i]);
  else if (args[i] === '--test-name-pattern') testNamePattern = args[++i];
  else if (args[i] === '--proxy') transparent = true;
  else if (args[i] === '--plan') planOnly = true;
  else if (args[i] === '--transport') transport = args[++i];
  else {
    console.error(`unknown argument ${args[i]}`);
    process.exit(2);
  }
}
if (transport !== undefined) {
  if (!['ws','wss','tls'].includes(transport)) { console.error('transport must be ws, wss or tls'); process.exit(2); }
  process.env.CRAFTMAX_TRANSPORT = transport;
}
if (only.includes('restart')) {
  // Explicit disposable profile, never an implicit/default adapter gate.
  if (only.length !== 1 || transparent || transport || testNamePattern !== undefined || args.includes('--config')) {
    console.error('restart owns fresh Paper/Velocity/PicoLimbo fixtures; run it alone without endpoint overrides');
    process.exit(2);
  }
  if (planOnly) {
    console.log('CONFORMANCE PLAN ONLY - restart (owned disposable fixture); no suites executed');
    process.exit(0);
  }
  if (process.env.CRAFTMAX_RESTART_DISPOSABLE !== 'yes') {
    console.error('restart requires CRAFTMAX_RESTART_DISPOSABLE=yes');
    process.exit(2);
  }
  const child = spawn(process.execPath, ['--test', join(here, 'restart.test.mjs')], {stdio:'inherit', env:process.env});
  process.exit(await new Promise(resolve => { child.on('exit', code => resolve(code ?? 1)); child.on('error', () => resolve(1)); }));
}
if (only.includes('owner')) {
  // Deliberately opt-in: a scripted-input subset, not the full helper suites.
  if (only.length !== 1 || transparent || transport || testNamePattern !== undefined) {
    console.error('owner must run alone without proxy, transport or test-name overrides');
    process.exit(2);
  }
  const cfg = JSON.parse(readFileSync(config, 'utf8'));
  if (cfg.fixture === 'player') { console.error('owner requires a disposable reference server'); process.exit(2); }
  console.log('OWNER SCRIPTED SUBSET - not full helper/client-adapter conformance');
  if (planOnly) { console.log('PLAN ONLY - no tests executed'); process.exit(0); }
  const child = spawn(process.execPath, ['--test', join(here, 'owner.test.mjs')], {
    stdio: 'inherit', env: { ...childEnvironment(cfg), CRAFTMAX_CONFIG: config },
  });
  process.exit(await new Promise(resolve => { child.on('exit', code => resolve(code ?? 1)); child.on('error', () => resolve(1)); }));
}
if (only.includes('build-quality')) {
  // Heavy owned-world qualification is explicit-only, never a default smoke suite.
  if (only.length !== 1 || transparent || transport || testNamePattern !== undefined || args.includes('--config')) {
    console.error('build-quality owns fresh Paper fixtures; run it alone without endpoint/proxy overrides');
    process.exit(2);
  }
  if (planOnly) {
    console.log('CONFORMANCE PLAN ONLY - build-quality (fresh owned Paper); no suites executed');
    process.exit(0);
  }
  const child = spawn(process.execPath, ['--test', join(here, '../../evals/build-quality/paper.test.mjs')], {
    stdio: 'inherit', env: {...process.env, CRAFTMAX_BQ_PAPER:'1'},
  });
  process.exit(await new Promise(resolve => { child.on('exit', code => resolve(code ?? 1)); child.on('error', () => resolve(1)); }));
}
for (const s of only) if (!SUITES.includes(s)) {
  console.error(`unknown suite ${s}; suites: ${SUITES.join(', ')}`);
  process.exit(2);
}
let plan;
try { plan = loadSuitePlan(config, only); }
catch (error) { console.error(`conformance configuration: ${error.message}`); process.exit(2); }
const want = plan.selected;
const files = [];
for (const s of want) {
  const f = join(here, `${s}.test.mjs`);
  if (!existsSync(f)) {
    console.error(`required suite ${s} is missing: ${f}`);
    process.exit(1);
  }
  files.push(f);
}
if (!files.length) {
  console.error('no suites to run');
  process.exit(1);
}
console.log(formatSuitePlan(plan, { planOnly }));
if (planOnly) process.exit(0);
const cfg = JSON.parse(readFileSync(config, 'utf8'));
if (cfg.fixture === 'player' && (process.env.CRAFTMAX_CLIENT_CONFORMANCE !== 'yes' || !process.env.CLIENT_UPSTREAM_DIRECTORY)) {
  console.error('player conformance requires the owned disposable launcher and pinned upstream; reference endpoint fallback is forbidden');
  process.exit(2);
}
if (transparent && cfg.fixture === 'player') {
  console.error('client fixture owns its endpoint; --proxy is not wired and cannot be silently bypassed');
  process.exit(2);
}
const ep = transparent ? endpointConfig(cfg) : null;
const proxy = transparent ? await new FaultProxy({upstream: ep.url, tls: ep.tls}).start() : null;
const preload = cfg.fixture === 'player' && process.env.CRAFTMAX_CLIENT_CONFORMANCE === 'yes' ? ['--import', new URL('./client-bootstrap.mjs', import.meta.url).href] : [];
if (testNamePattern !== undefined) console.log(`TARGETED ONLY test-name-pattern=${testNamePattern}; not complete suite acceptance`);
const r = spawn(process.execPath, [...preload, '--test', '--test-concurrency=1', ...(testNamePattern !== undefined ? ['--test-name-pattern', testNamePattern] : []), ...files], {
  stdio: 'inherit',
  env: { ...childEnvironment(cfg), CRAFTMAX_CONFIG: config, ...(proxy ? {CRAFTMAX_PROXY_URL: proxy.url} : {}) },
});
const status = await new Promise(resolve => { r.on('exit', code => resolve(code ?? 1)); r.on('error', () => resolve(1)); });
await proxy?.close();
process.exit(status);