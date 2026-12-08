#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export function options(argv) {
  const opts = { cogletDir: resolve(root, '../coglet'), harnessDir: resolve(root, '../aide-harness-v4'), count: 20 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (['--offline', '--attach', '--skip-build'].includes(flag)) opts[flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = true;
    else if (['--coglet-dir', '--harness-dir', '--state', '--body', '--player', '--output', '--samples'].includes(flag) && argv[i + 1]) {
      const key = flag === '--samples' ? 'count' : flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      opts[key] = key === 'count' ? Number(argv[++i]) : argv[++i];
    } else throw Error('Usage: start.mjs [--attach] [--state DIR] [--body ID | --player ID] [--coglet-dir ../coglet] [--harness-dir ../aide-harness-v4] [--skip-build]; bench.mjs also accepts --offline --samples 20 --output FILE');
  }
  for (const key of ['cogletDir', 'harnessDir', 'state', 'output']) if (opts[key]) opts[key] = resolve(opts[key]);
  assert.ok(Number.isSafeInteger(opts.count) && opts.count >= 20 && opts.count <= 1000, 'Use 20..1000 samples');
  return opts;
}
function run(command, args, env, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: [input === undefined ? 'ignore' : 'pipe', 'inherit', 'inherit'] });
    const stop = () => child.kill('SIGTERM');
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      process.off('SIGINT', stop); process.off('SIGTERM', stop);
      code === 0 ? resolve() : reject(Error(`${command} failed (${signal ?? code})`));
    });
    if (input !== undefined) child.stdin.end(input);
  });
}
export async function launch(opts = {}) {
  const docker = process.env.DOCKER ?? 'docker';
  for (const file of ['skills/minecraft/runner.mjs', 'skills/minecraft/_toolbox.js']) assert.ok(existsSync(join(opts.cogletDir, file)), `Missing ${file}; clone the public coglet repository`);
  assert.ok(existsSync(join(opts.harnessDir, 'demo/relay.mjs')), 'Clone aide-harness-v4 beside craftmax');
  assert.ok(!(opts.benchmark && opts.attach), 'Live benchmark mutates terrain: never attach it to an existing world');
  const cache = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'craftmax');
  mkdirSync(cache, { recursive: true });
  const state = opts.state ?? (opts.benchmark ? mkdtempSync(join(cache, 'fast-loop-bench-')) : join(cache, 'aide-fast-loop'));
  mkdirSync(state, { recursive: true });
  const env = { ...process.env, BIND: '127.0.0.1', CRAFTMAX_STATE: state,
    MC_PORT: process.env.MC_PORT ?? '28665', RCON_PORT: process.env.RCON_PORT ?? '28675', ADAPTER_PORT: process.env.ADAPTER_PORT ?? '28680' };
  const image = process.env.AIDE_FAST_LOOP_IMAGE ?? 'aide-harness-v4:fast-loop';
  let owned = false;
  try {
    if (!opts.skipBuild) {
      for (const pkg of ['connector', 'driver', 'minds']) await run('npm', ['--prefix', pkg, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], env);
      if (!opts.attach) {
        env.JAVA_HOME = execFileSync(join(root, 'demo/jdk.sh'), ['home'], { env, encoding: 'utf8' }).trim();
        await run(join(root, 'adapter/gradlew'), ['-p', 'adapter', '--no-daemon', 'jar', '-x', 'test'], env);
      }
      await run(docker, ['build', '-t', image, opts.harnessDir], env);
    }
    if (!opts.attach) {
      // Own only the server we start; never stop a previously running server.
      assert.ok(!existsSync(join(state, 'paper.pid')), 'State has paper.pid; use --attach or a fresh --state directory');
      owned = true;
      await run(join(root, 'demo/server.sh'), ['up'], env);
    }
    const tokenFile = join(state, 'adapter.token');
    assert.ok(existsSync(tokenFile), 'No adapter.token in --state');
    const containerEnv = { ...env, ADAPTER_TOKEN_FILE: tokenFile,
      AIDE_SPEAKER_MODEL: process.env.AIDE_SPEAKER_MODEL ?? 'openrouter/openai/gpt-5.4-mini',
      AIDE_SPEAKER_THINKING: process.env.AIDE_SPEAKER_THINKING ?? process.env.AIDE_THINKING_LEVEL ?? 'off' };
    const args = ['run', '--rm', '-i', '--network', 'host', '--user', `${process.getuid()}:${process.getgid()}`,
      '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--security-opt', 'seccomp=unconfined', '--security-opt', 'apparmor=unconfined',
      '--tmpfs', '/tmp:exec', '--tmpfs', '/workspace:exec,mode=1777'];
    for (const dir of [root, opts.cogletDir, state]) args.push('--mount', `type=bind,source=${dir},target=${dir},readonly`);
    // Explicit output directory mount; all other host mounts stay read-only.
    if (opts.output) args.push('--mount', `type=bind,source=${dirname(opts.output)},target=/results`);
    for (const key of ['CRAFTMAX_STATE', 'MC_PORT', 'RCON_PORT', 'ADAPTER_PORT', 'ADAPTER_TOKEN_FILE', 'AIDE_SPEAKER_MODEL', 'AIDE_SPEAKER_THINKING']) args.push('-e', key);
    args.push('-e', 'FAST_LOOP_CONTAINER=1', '--entrypoint', 'sh', image, '-c',
      'IFS= read -r DEMO_INFERENCE_KEY; export DEMO_INFERENCE_KEY; exec node "$@"', 'fast-loop',
      join(root, 'examples/aide-fast-loop/worker.mjs'), '--coglet-dir', opts.cogletDir, '--samples', String(opts.count));
    if (opts.benchmark) args.push('--benchmark');
    if (opts.body) args.push('--body', opts.body);
    if (opts.player) args.push('--player', opts.player);
    if (opts.output) args.push('--output', `/results/${opts.output.split('/').at(-1)}`);
    // Provider credential never enters Docker config/argv/a file. Empty permits
    // the no-model policy benchmark; Speaker chat then fails explicitly.
    await run(docker, args, containerEnv, `${process.env.OPENROUTER_API_KEY ?? ''}\n`);
  } finally {
    if (owned) await run(join(root, 'demo/server.sh'), ['down'], env);
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launch(options(process.argv.slice(2))).catch(e => { console.error(e.message); process.exitCode = 1; });
}
