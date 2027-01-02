// Offline guard for `docker compose up --build`: no Docker, network or server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {admitter, read, repo, stage, tracked} from '../test-support/quickstart-context.mjs';

const files = tracked(), admitted = files.filter(admitter());
const dockerfile = read('demo/quickstart.Dockerfile');
const section = name => dockerfile.split(/^(?=FROM )/m).find(s => s.split('\n')[0].endsWith(` AS ${name}`));

test('every tracked Java main source, plugin resource and spec schema is admitted', () => {
  const needed = files.filter(f => f.startsWith('adapter/src/main/') ||
    (/^spec\/v0\.1\/.*\.json$/.test(f) && !f.startsWith('spec/v0.1/examples/')));
  assert.ok(needed.some(f => f.endsWith('.java')) && needed.some(f => f.startsWith('spec/')));
  const kept = new Set(admitted);
  assert.deepEqual(needed.filter(f => !kept.has(f)), []);
});

test('credentials and untracked local state stay out of the context', () => {
  const admits = admitter();
  for (const file of ['.env', '.git/config', 'adapter/build/libs/craftmax-adapter.jar', 'driver/node_modules/ws/index.js',
    'driver/src/adapter.token', 'driver/src/rcon.secret', 'minds/core/server.key', 'minds/core/.env',
    'minds/untracked/credentials.json', 'minds/core/credentials.json', 'sdk/js/node_modules/ws/index.js',
    'spec/v0.1/ops/.env', 'packs/demo-town/operator.key', 'examples/other.mjs']) assert.equal(admits(file), false, file);
});

test('the sidecar stage resolves every import of the quickstart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'quickstart-context-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const context = join(dir, 'context'), app = join(dir, 'app'), sidecar = section('sidecar');
  stage(context, admitted);
  for (const line of sidecar.split('\n').filter(l => l.startsWith('COPY '))) {
    const args = line.split(/\s+/).slice(1), target = args.pop();
    for (const source of args) {
      assert.ok(existsSync(join(context, source)), `COPY source is not admitted: ${source}`);
      cpSync(join(context, source), join(app, target, target.endsWith('/') && !source.endsWith('/') ? source.split('/').at(-1) : ''), {recursive: true});
    }
  }
  // What `npm ci` provides, taken from the installed driver dependencies. Only
  // third-party packages are linked; the local client is built from the context.
  const installed = join(repo, 'driver/node_modules');
  const link = (into, name) => {
    mkdirSync(dirname(join(into, name)), {recursive: true});
    symlinkSync(join(installed, name), join(into, name));
  };
  const driverModules = join(app, 'driver/node_modules');
  mkdirSync(driverModules, {recursive: true});
  for (const name of readdirSync(installed)) if (name !== '@softmax' && !name.startsWith('.')) link(driverModules, name);
  const node = args => spawnSync(process.execPath, args, {cwd: app, encoding: 'utf8', env: {...process.env, HOME: dir}});
  const built = node(['sdk/js/build.mjs']);
  assert.equal(built.status, 0, built.stderr);
  const client = join(driverModules, '@softmax/craftmax-client');
  const manifest = JSON.parse(readFileSync(join(app, 'sdk/js/package.json'), 'utf8'));
  for (const entry of ['package.json', ...manifest.files])
    if (existsSync(join(app, 'sdk/js', entry))) cpSync(join(app, 'sdk/js', entry), join(client, entry), {recursive: true});
  if (/^RUN npm --prefix minds ci /m.test(sidecar))
    for (const name of Object.keys(JSON.parse(readFileSync(join(app, 'minds/package.json'), 'utf8')).dependencies))
      link(join(app, 'minds/node_modules'), name);

  // reviewed-pack is imported lazily, on the first villager reply.
  const loaded = node(['--input-type=module', '-e',
    "await import('./examples/quickstart-sidecar.mjs'); await import('./minds/reply-filter/reviewed-pack.js');"]);
  assert.equal(loaded.status, 0, loaded.stderr);

  // Also follow literal relative imports that a plain load would not execute.
  const seen = new Set(), queue = [join(app, 'examples/quickstart-sidecar.mjs')];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || file.endsWith('.json')) continue;
    seen.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g)) {
      const next = resolve(dirname(file), specifier);
      assert.ok(existsSync(next), `${relative(app, file)} imports ${specifier}`);
      queue.push(next);
    }
  }
});

test('image and Compose versions follow the adapter build', () => {
  const java = read('adapter/build.gradle').match(/JavaLanguageVersion\.of\((\d+)\)/)[1];
  const [, paper, build, channel] = read('adapter/gradle.properties').match(/^paper_api=([\d.]+)\.build\.(\d+)-(\w+)$/m);
  const compose = read('docker-compose.yml');
  const setting = key => compose.match(new RegExp(`^ +${key}: "?([^"\\n]+)"?$`, 'm'))?.[1];
  assert.ok(section('adapter-build').startsWith(`FROM eclipse-temurin:${java}-jdk `));
  assert.ok(section('paper').startsWith(`FROM itzg/minecraft-server:java${java} `));
  assert.equal(setting('VERSION'), paper);
  assert.equal(setting('PAPER_BUILD'), build);
  assert.equal(setting('PAPER_CHANNEL'), channel === 'stable' ? undefined : 'experimental');
});
