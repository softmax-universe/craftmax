#!/usr/bin/env node
// Build from canonical sources, never a sibling checkout or an installed driver.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const packageFiles = [
  'skills/cogent/', 'connector/',
  // The default synthesis simulator imports these trusted offline IO fixtures.
  'skills/cogent/tests/survival-fixture.mjs', 'skills/cogent/tests/fixture.mjs',
  'coglets/minecraft-helper/helper.catalog.v1.json', 'coglets/minecraft-helper/helper.catalog.v1.sha256',
  // Only driver adapters used by the supported connector/host modules. Reference
  // AgentSession hosts, MCP and owner test clients need checkout-only dependencies.
  'driver/src/client.mjs', 'driver/src/schema.mjs', 'driver/src/text-authority.mjs',
  'driver/src/creative-build-job.mjs',
  'minds/reply-filter/', 'minds/core/', 'minds/model-port/',
  'minds/villager/validate-pack.mjs', 'minds/villager/policy.js',
  'minds/villager/schema/', 'packs/demo-town/villagers.json',
  'packs/demo-town/places.json', 'packs/demo-town/quests.json', 'packs/demo-town/lore.md',
  'minds/design/index.js', 'minds/design/geometry.js', 'minds/crafting/plan.js',
  'minds/village-director/dialogue.js', 'minds/village-director/evidence.js', 'spec/v0.1/', 'sdk/js/', 'docs/cogent-guide.md', 'LICENSE',
];
const args = process.argv.slice(2);
let out, version = '0.0.0';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i];
  else if (args[i] === '--version') version = args[++i]?.replace(/^v/, '');
  else throw Error('Usage: pack-connector.mjs --out DIRECTORY [--version VERSION]');
}
if (!out || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) throw Error('Invalid output directory or version');
out = path.resolve(out);
mkdirSync(out, { recursive: true });
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean));
const stage = mkdtempSync(path.join(tmpdir(), 'craftmax-connector-'));
const npm = (args, cwd = stage) => execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
try {
  const copy = (name) => cpSync(path.join(root, name), path.join(stage, name), {
    recursive: true,
    filter: source => {
      const relative = path.relative(root, source).split(path.sep).join('/');
      return !['node_modules', 'test', 'tests', 'test-support', 'paper', '.git'].includes(path.basename(source))
        && relative !== 'connector/reference'
        && !['connector/runtime/fixture.mjs', 'connector/runtime/numbers_ws_fixture.mjs'].includes(relative)
        && !source.endsWith('.test.mjs')
        && (tracked.has(relative) || [...tracked].some(file => file.startsWith(relative + '/')));
    },
  });
  for (const name of packageFiles) {
    mkdirSync(path.dirname(path.join(stage, name)), { recursive: true });
    copy(name);
  }
  // SDK prepare uses the canonical type generator, not copied/ignored schema output.
  mkdirSync(path.join(stage, 'driver/bin'), { recursive: true });
  cpSync(path.join(root, 'driver/bin/gen-types.mjs'), path.join(stage, 'driver/bin/gen-types.mjs'), { recursive: true });
  execFileSync(process.execPath, ['sdk/js/build.mjs'], { cwd: stage, stdio: 'inherit' });
  const connector = JSON.parse(readFileSync(path.join(root, 'connector/package.json'), 'utf8'));
  const manifest = {
    name: 'craftmax-connector', version, type: 'module', license: 'MIT',
    description: 'CraftMax Connector and native host capability catalog',
    engines: { node: '>=24' },
    exports: {
      '.': './connector/index.mjs',
      './capability-catalog': './connector/capability-catalog.mjs',
      './traces-shipper': './connector/traces-shipper.mjs',
      './adapter-transport': './connector/adapter-transport.mjs',
    },
    dependencies: { ...connector.dependencies, '@softmax/craftmax-client': 'file:./sdk/js' },
    // Materialize and bundle the local SDK. Consumers need neither symlinks nor prepare scripts.
    bundleDependencies: ['@softmax/craftmax-client'],
    files: packageFiles,
  };
  writeFileSync(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  npm(['install', '--install-links', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund']);
  // npm may prepare the local SDK while materializing it. Do not publish its
  // checkout-only build entrypoint after the generated runtime assets are ready.
  rmSync(path.join(stage, 'sdk/js/build.mjs'));
  const [{ filename }] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', out]));
  const digest = createHash('sha256').update(readFileSync(path.join(out, filename))).digest('hex');
  writeFileSync(path.join(out, filename + '.sha256'), `${digest}  ${filename}\n`);
  console.log(`${path.join(out, filename)}\n${digest}  ${filename}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
