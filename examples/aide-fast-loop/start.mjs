#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
import { commandRunner } from './processes.mjs';
export function options(argv) {
  const opts = { cogletDir: resolve(root, '../coglet'), count: 20 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (['--offline', '--attach', '--skip-build'].includes(flag)) opts[flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = true;
    else if (['--coglet-dir', '--platform-url', '--workspace', '--token-file', '--state', '--body', '--player', '--output', '--samples'].includes(flag) && argv[i + 1]) {
      const key = flag === '--samples' ? 'count' : flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      opts[key] = key === 'count' ? Number(argv[++i]) : argv[++i];
    } else throw Error('Usage: start.mjs [--attach] [--state DIR] [--body ID | --player ID] [--coglet-dir ../coglet] [--platform-url URL --workspace ID --token-file FILE] [--skip-build]; bench.mjs also accepts --offline --samples 20 --output FILE');
  }
  for (const key of ['cogletDir', 'tokenFile', 'state', 'output']) if (opts[key]) opts[key] = resolve(opts[key]);
  if (opts.platformUrl || opts.workspace || opts.tokenFile) {
    assert.ok(opts.platformUrl && opts.workspace && opts.tokenFile, 'Endpoint needs URL, workspace and token file');
    const url = new URL(opts.platformUrl);
    assert.ok(!url.username && !url.password && !url.search && !url.hash, 'No credentials or query in endpoint URL');
    assert.ok(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)), 'Endpoint needs HTTPS or loopback HTTP');
  }
  assert.ok(Number.isSafeInteger(opts.count) && opts.count >= 20 && opts.count <= 1000, 'Use 20..1000 samples');
  return opts;
}
export async function launch(opts = {}) {
  assert.ok(!opts.offline, 'Use bench.mjs --offline for the synthetic benchmark');
  assert.ok(opts.attach || process.env.EULA === 'TRUE', 'Set EULA=TRUE to accept the Minecraft EULA for an owned server');
  if (!opts.platformUrl) for (const file of ['skills/minecraft/runner.mjs', 'skills/minecraft/_toolbox.js']) assert.ok(existsSync(join(opts.cogletDir, file)), `Missing ${file}; clone the public coglet repository`);
  assert.ok(!(opts.benchmark && opts.platformUrl), 'Endpoint mode delegates policy/telemetry to the external harness; use its benchmark');
  assert.ok(!(opts.benchmark && opts.attach), 'Live benchmark mutates terrain: never attach it to an existing world');
  const cache = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'craftmax');
  mkdirSync(cache, { recursive: true });
  const state = opts.state ?? (opts.benchmark ? mkdtempSync(join(cache, 'fast-loop-bench-')) : join(cache, 'aide-fast-loop'));
  mkdirSync(state, { recursive: true });
  const env = { ...process.env, BIND: '127.0.0.1', CRAFTMAX_STATE: state,
    MC_PORT: process.env.MC_PORT ?? '28665', RCON_PORT: process.env.RCON_PORT ?? '28675', ADAPTER_PORT: process.env.ADAPTER_PORT ?? '28680' };
  const commands = commandRunner({ cwd: root, env });
  const run = (command, args, options) => commands.run(command, args, options);
  let owned = false;
  try {
    if (!opts.skipBuild) {
      for (const pkg of ['connector', 'driver', 'minds']) await run('npm', ['--prefix', pkg, 'ci', '--ignore-scripts', '--no-audit', '--no-fund']);
      if (!opts.attach) {
        env.JAVA_HOME = execFileSync(join(root, 'demo/jdk.sh'), ['home'], { env, encoding: 'utf8' }).trim();
        await run(join(root, 'adapter/gradlew'), ['-p', 'adapter', '--no-daemon', 'jar', '-x', 'test']);
      }

    }
    if (!opts.attach) {
      // Own only the server we start; never stop a previously running server.
      assert.ok(!existsSync(join(state, 'paper.pid')), 'State has paper.pid; use --attach or a fresh --state directory');
      owned = true;
      await run(join(root, 'demo/server.sh'), ['up']);
    }
    const tokenFile = join(state, 'adapter.token');
    assert.ok(existsSync(tokenFile), 'No adapter.token in --state');
    env.ADAPTER_TOKEN_FILE = tokenFile;
    const args = [join(root, 'examples/aide-fast-loop/worker.mjs'), '--coglet-dir', opts.cogletDir, '--samples', String(opts.count)];
    if (opts.benchmark) args.push('--benchmark');
    if (opts.body) args.push('--body', opts.body);
    if (opts.player) args.push('--player', opts.player);
    if (opts.output) args.push('--output', opts.output);
    if (opts.platformUrl) args.push('--platform-url', opts.platformUrl, '--workspace', opts.workspace, '--token-file', opts.tokenFile);
    await run(process.execPath, args);
  } finally {
    try { if (owned) await run(join(root, 'demo/server.sh'), ['down'], { cleanup: true }); }
    finally { commands.dispose(); }
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launch(options(process.argv.slice(2))).catch(e => { console.error(e.message); process.exitCode = 1; });
}
