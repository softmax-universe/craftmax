// Single-command owned launcher. All fixture resources live in one fresh directory.
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';

if (process.env.EULA !== 'TRUE') throw Error('Set EULA=TRUE to accept the Minecraft EULA for this disposable local server.');
if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Node 22+ is required.');
const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const state = mkdtempSync(join(tmpdir(), 'craftmax-fast-loop-'));
const output = resolve(process.argv[2] ?? `fast-loop-${randomUUID()}.json`);
if (existsSync(output)) throw Error('Refusing to overwrite benchmark evidence');
const env = { ...process.env, CRAFTMAX_STATE: state, BIND: '127.0.0.1', SERVER_NAME: 'fast-loop',
  CRAFTMAX_MAX_HELPERS_PER_OWNER: '1', CRAFTMAX_TRANSPORT: 'ws', ADAPTER_AUTH: 'token',
  // Never inherit an arbitrary endpoint, mesh, optional acts or model credentials into the owned fixture.
  CRAFTMAX_MESH_REGISTRY: '', CRAFTMAX_FIXTURE_TERRAIN: '', CRAFTMAX_MESH_SIDE: '', CRAFTMAX_MESH_PEER: '',
  CRAFTMAX_PLAYER_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '' };
for (const key of ['CLEAR_AREA', 'FILL_AREA', 'BLUEPRINT', 'COLLECT', 'TORCH', 'HARVEST', 'TILL_SOW', 'EXPLORE']) env[`CRAFTMAX_${key}`] = 'false';
const portServers = [];
for (const name of ['MC_PORT', 'RCON_PORT', 'ADAPTER_PORT']) {
  const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  env[name] = String(server.address().port); portServers.push(server);
}
for (const server of portServers) await new Promise(resolve => server.close(resolve));
let current, interrupted = false;
const interrupt = () => { interrupted = true; current?.kill('SIGTERM'); };
process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
function run(command, args, options = {}) {
  if (interrupted && !options.cleanup) return Promise.reject(Error('launcher interrupted'));
  return new Promise((resolve, reject) => {
    current = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'], ...options });
    current.once('error', reject);
    current.once('exit', (code, signal) => { current = null; code === 0 ? resolve() : reject(Error(`${command} exited ${code ?? signal}`)); });
  });
}
console.log(`Owned fixture: ${state}\nEvidence: ${output}`);
let started = false;
try {
  await run('npm', ['--prefix', 'driver', 'ci', '--no-audit', '--no-fund']);
  await run('npm', ['--prefix', 'connector', 'ci', '--no-audit', '--no-fund']);
  // Dynamic import occurs only after installation, so a fresh checkout works.
  const { HARNESS_PIN, benchmark } = await import('./benchmark.mjs');
  let harness = process.env.AIDE_HARNESS_REPO ? resolve(process.env.AIDE_HARNESS_REPO) : join(state, 'aide-harness');
  if (!process.env.AIDE_HARNESS_REPO) {
    await run('git', ['init', harness]);
    await run('git', ['-C', harness, 'remote', 'add', 'origin', 'https://github.com/softmax-universe/aide-harness.git']);
    await run('git', ['-C', harness, 'fetch', '--depth', '1', 'origin', HARNESS_PIN]);
    await run('git', ['-C', harness, 'checkout', '--detach', 'FETCH_HEAD']);
  }
  // Capture only the JDK path; server.sh env would contain secrets and is deliberately not printed.
  const { execFileSync } = await import('node:child_process');
  env.JAVA_HOME = execFileSync('bash', ['demo/jdk.sh', 'home'], { cwd: root, env, encoding: 'utf8' }).trim();
  await run('bash', ['-c', 'cd adapter && ./gradlew --no-daemon jar -x test']);
  // Pin this run's plugin rather than allowing inherited ADAPTER_JAR/JAVA/PAPER_JAR overrides.
  env.ADAPTER_JAR = join(root, 'adapter/build/libs/craftmax-adapter.jar');
  env.JAVA = join(env.JAVA_HOME, 'bin/java'); delete env.PAPER_JAR;
  started = true;
  await run('bash', ['demo/server.sh', 'up']);
  const report = await benchmark({ stateDir: state, harnessDir: harness, mcPort: Number(env.MC_PORT),
    rconPort: Number(env.RCON_PORT), adapterPort: Number(env.ADAPTER_PORT), output });
  if (!report.acceptance.passed) process.exitCode = 1;
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
  if (started) {
    try { await run('bash', ['demo/server.sh', 'down'], { cleanup: true }); }
    catch (error) { console.error(error); process.exitCode = 1; }
  }
  // Preserve logs, but never copy rcon.secret, adapter.token or server.properties into evidence.
  if (existsSync(join(state, 'paper.log'))) {
    mkdirSync(`${output}.logs`, { recursive: true });
    copyFileSync(join(state, 'paper.log'), join(`${output}.logs`, 'paper.log'));
  }
  process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
  console.log(`Stopped owned server. Private fixture state retained for diagnosis: ${state}`);
}
