// Workspace/dependency preparation for launch.sh; no provider provisioning.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { modelFiles } from './preflight.mjs';

const packages = ['driver', 'connector', 'minds'];
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    if (['node_modules', '.git'].includes(entry.name)) return [];
    const path = join(directory, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}
export function dependenciesStale(root) {
  const marker = join(root, 'driver/node_modules/@softmax/craftmax-client/package.json');
  if (!existsSync(marker)) return true;
  for (const name of packages) {
    const directory = join(root, name);
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json')));
    for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
      if (!existsSync(join(directory, 'node_modules', dependency, 'package.json'))) return true;
    }
    if (['package.json', 'package-lock.json'].some(file => statSync(join(directory, file)).mtimeMs > statSync(join(directory, 'node_modules')).mtimeMs)) return true;
  }
  const installed = statSync(marker).mtimeMs;
  return ['spec/v0.1', 'sdk/js'].some(source => files(join(root, source)).some(file => statSync(file).mtimeMs > installed));
}
export function refreshDependencies(root, run = execFileSync) {
  if (!dependenciesStale(root)) return false;
  for (const name of packages) run('npm', ['--prefix', join(root, name), 'ci', ...(name === 'minds' ? ['--ignore-scripts'] : [])], { stdio: 'inherit' });
  return true;
}

export async function prepareWorkspace(env, { temporaryRoot = tmpdir(), pin: suppliedPin } = {}) {
  if (!env.AIDE2_HARNESS_V4) throw Error('AIDE2_HARNESS_V4 required');
  const harness = resolve(env.AIDE2_HARNESS_V4);
  const sourceModels = modelFiles({
    AIDE_SPEAKER_MODEL_CONFIG: env.AIDE_SPEAKER_MODEL_CONFIG || env.AIDE_MODEL_CONFIG,
    AIDE_BUILDER_MODEL_CONFIG: env.AIDE_BUILDER_MODEL_CONFIG || env.AIDE_MODEL_CONFIG,
  });
  if (!existsSync(join(harness, 'controller/node_modules/ws/package.json'))) throw Error('Install harness dependencies: npm --prefix "$AIDE2_HARNESS_V4/controller" ci');
  const pin = suppliedPin ?? (await import(pathToFileURL(join(harness, 'pin.mjs')))).pin;
  const directory = mkdtempSync(join(temporaryRoot, 'craftmax-deck-workspace-'));
  const cleanup = () => rmSync(directory, { recursive: true, force: true });
  try {
    const sources = join(directory, '.sources');
    mkdirSync(sources);
    const repository = source => {
      const copy = resolve(sources, source);
      if (!copy.startsWith(sources + '/')) throw Error('Invalid harness coglet source');
      if (!existsSync(copy)) {
        cpSync(join(harness, source), copy, { recursive: true, dereference: true,
          filter: path => !/(^|\/)(node_modules|data|\.git)(\/|$)/.test(relative(harness, path)) });
        const git = (...args) => execFileSync('git', ['-c', 'user.name=AIDE', '-c', 'user.email=aide@localhost', ...args], { cwd: copy, stdio: 'pipe' });
        git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'Seed bundled coglet');
      }
      return copy;
    };
    const registry = JSON.parse(readFileSync(join(harness, 'registry.json')));
    delete registry.craftmax;
    writeFileSync(join(directory, 'registry.json'), JSON.stringify(pin(registry, repository, join(directory, 'coglets.git')), null, 2));
    rmSync(sources, { recursive: true, force: true });
    symlinkSync(join(harness, 'controller/node_modules'), join(directory, 'node_modules'));
    const models = {};
    for (const [key, source] of Object.entries(sourceModels)) {
      const role = key === 'AIDE_SPEAKER_MODEL_CONFIG' ? 'speaker' : 'builder';
      const parent = join(directory, role);
      mkdirSync(parent, { mode: 0o700 });
      models[key] = join(parent, 'model.json');
      writeFileSync(models[key], readFileSync(source), { mode: 0o600, flag: 'wx' });
    }
    return { directory, env: { ...env, ...models, AIDE2_HARNESS_V4: harness, AIDE_WORKSPACE: directory }, cleanup };
  } catch (error) { cleanup(); throw error; }
}
