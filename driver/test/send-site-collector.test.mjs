import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {audit, buildCensus, collectSources, snapshot} from '../test-support/send-site-census.mjs';

function repository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'census-git-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], {stdio: 'pipe'});
  git('init', '-q');
  const put = (name, text = 'export const value = 1;\n') => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, text);
  };
  return {root, git, put};
}

test('collector inventories cached and untracked source with NUL-safe paths and raw bytes', t => {
  const {root, git, put} = repository(t);
  const files = ['driver/src/tracked.mjs', 'connector/new file.cjs', 'minds/new\nline.js',
    'evals/local.mjs', 'ops/local.mjs', 'examples/local.mjs', 'sdk/js/src/local.mjs'];
  for (const file of files) put(file);
  git('add', files[0]);
  put('driver/src/deleted.mjs');
  git('add', 'driver/src/deleted.mjs');
  fs.unlinkSync(path.join(root, 'driver/src/deleted.mjs'));
  put('driver/src/data.json', '{}');
  put('outside/unimported.mjs');
  const sources = collectSources(root);
  assert.deepEqual([...sources.keys()], [...files].sort());
  for (const file of files) assert.deepEqual(sources.get(file), fs.readFileSync(path.join(root, file)));
});

test('ignored native source clones stay out but force-tracked ignored paths remain inventoried', t => {
  const {root, git, put} = repository(t);
  const prefix = 'examples/coglet-companion/.source/';
  put('examples/coglet-companion/.gitignore', '.source/\n');
  put(prefix + 'upstream/invalid.js', 'not valid JavaScript {');
  fs.symlinkSync('missing', path.join(root, prefix, 'upstream/dangling.mjs'));
  put('examples/aide-command-deck/native-product.mjs');
  assert.deepEqual([...collectSources(root).keys()], ['examples/aide-command-deck/native-product.mjs']);
  put(prefix + 'owned.mjs');
  git('add', '-f', prefix + 'owned.mjs');
  assert(collectSources(root).has(prefix + 'owned.mjs'));
  // Directory names are not blanket exemptions for tracked source.
  put('examples/dist/owned.mjs');
  put('.gitignore', 'dist/\n');
  git('add', '-f', 'examples/dist/owned.mjs');
  assert(collectSources(root).has('examples/dist/owned.mjs'));
});

test('local import closure still includes ignored and out-of-scope modules', t => {
  const {root, put} = repository(t);
  put('.gitignore', 'examples/coglet-companion/.source/\n');
  const imported = 'examples/coglet-companion/.source/owned.mjs';
  put('driver/src/main.mjs', `import '../../${imported}';`);
  put(imported, "export * from '../../../shared/capability.mjs';");
  put('shared/capability.mjs', 'export const deliver = socket => socket.send("raw");');
  const sources = collectSources(root);
  assert(!sources.has(imported));
  assert(!sources.has('shared/capability.mjs'));
  const census = buildCensus(root, sources);
  assert.deepEqual(census.errors, []);
  for (const file of [imported, 'shared/capability.mjs']) {
    assert(census.reachable.has(file), file);
    assert(snapshot(census)[file], file);
  }
  assert(census.modules.get('shared/capability.mjs').calls.some(call => call.callee === 'socket.send'));
});

test('ignored local imports cannot bypass fixture, legacy or dynamic-import graph fences', t => {
  const {root, put} = repository(t);
  put('.gitignore', 'shared/\n');
  put('driver/src/main.mjs', "import '../../shared/bridge.mjs';");
  put('shared/bridge.mjs', "import '../driver/test/raw.mjs'; import '../minds/away/runtime.js'; import(moduleName);");
  put('driver/test/raw.mjs', 'socket.send("raw");');
  put('minds/away/runtime.js');
  const census = buildCensus(root);
  const errors = audit(census, snapshot(census));
  assert(errors.some(error => /product reaches fixture-only:.*shared\/bridge.mjs -> driver\/test\/raw.mjs/.test(error)));
  assert(errors.some(error => /product reaches legacy-callback:/.test(error)));
  assert(errors.some(error => /product unresolved dynamic import: shared\/bridge.mjs/.test(error)));
});

test('collector refuses file, dangling and directory symlinks', t => {
  for (const name of ['alias.mjs', 'dangling.mjs', 'linked-directory']) {
    const {root, put} = repository(t);
    put('driver/src/real.mjs');
    fs.symlinkSync(name === 'alias.mjs' ? 'real.mjs' : name === 'dangling.mjs' ? 'missing' : '.',
      path.join(root, 'driver/src', name));
    assert.throws(() => collectSources(root), /census refuses symlink:/, name);
  }
});

test('collector refuses symlink ancestors replacing a cached directory', t => {
  const {root, git, put} = repository(t);
  put('driver/src/owned/code.mjs');
  git('add', 'driver/src/owned/code.mjs');
  fs.renameSync(path.join(root, 'driver/src/owned'), path.join(root, 'elsewhere'));
  fs.symlinkSync('../../elsewhere', path.join(root, 'driver/src/owned'));
  assert.throws(() => collectSources(root), /census refuses symlink: driver\/src\/owned/);
});

test('import closure refuses ignored symlink files and ancestors', t => {
  for (const directory of [false, true]) {
    const {root, put} = repository(t);
    put('.gitignore', 'shared/\n');
    put('driver/src/main.mjs', "import '../../shared/alias/code.mjs';");
    put('shared/real/code.mjs');
    if (directory) fs.symlinkSync('real', path.join(root, 'shared/alias'));
    else {
      fs.mkdirSync(path.join(root, 'shared/alias'));
      fs.symlinkSync('../real/code.mjs', path.join(root, 'shared/alias/code.mjs'));
    }
    const census = buildCensus(root);
    assert(census.errors.some(error => /symlink import/.test(error)), census.errors.join('\n'));
    assert(!census.modules.has('shared/alias/code.mjs'));
  }
});

test('source analysis cache isolates records, source bytes and repository import resolution', t => {
  const first = repository(t), second = repository(t);
  const file = 'driver/src/main.mjs';
  const source = Buffer.from("import './child.mjs'; socket.send('raw');");
  first.put(file, source);
  first.put('driver/src/child.mjs');
  second.put(file, source);
  // The same bytes in a second checkout must not reuse the first import target.
  assert.deepEqual(buildCensus(first.root).errors, []);
  assert(buildCensus(second.root).errors.some(error => error.includes('missing local import: ./child.mjs')));
  const sources = collectSources(first.root);
  const original = buildCensus(first.root, sources);
  const expected = snapshot(original);
  original.modules.get(file).calls[0].callee = 'tampered';
  original.modules.get(file).imports[0].specifier = 'tampered';
  original.modules.get(file).imports[0].target = 'tampered';
  assert.deepEqual(snapshot(buildCensus(first.root, sources)), expected, 'returned records must not mutate cached analysis');
  // Buffer identity alone is insufficient: callers can edit it in place.
  const bytes = sources.get(file);
  bytes.write('fetch', bytes.indexOf('socket'));
  assert.notEqual(buildCensus(first.root, sources).modules.get(file).executableSignature, expected[file].executableSignature);
  first.put('driver/src/child.mjs', 'import(moduleName);');
  assert(buildCensus(first.root).errors.some(error => error.includes('product unresolved dynamic import: driver/src/child.mjs:')));
  fs.unlinkSync(path.join(first.root, 'driver/src/child.mjs'));
  assert(buildCensus(first.root).errors.some(error => error.includes('missing local import: ./child.mjs')));
});

test('cached identical source still resolves relative to each importing file', t => {
  const {root, put} = repository(t);
  put('driver/src/main.mjs', "import './child.mjs';");
  put('driver/src/child.mjs');
  put('connector/main.mjs', "import './child.mjs';");
  put('connector/child.mjs', "import '../driver/src/rcon.mjs';");
  put('driver/src/rcon.mjs');
  const census = buildCensus(root);
  assert.equal(census.modules.get('driver/src/main.mjs').imports[0].target, 'driver/src/child.mjs');
  assert.equal(census.modules.get('connector/main.mjs').imports[0].target, 'connector/child.mjs');
  assert(census.errors.some(error => error.includes('product reaches fixture-only:')));
});

test('collector fails closed outside a Git checkout instead of falling back to filesystem scanning', t => {
  const {root} = repository(t);
  fs.rmSync(path.join(root, '.git'), {recursive: true});
  assert.throws(() => collectSources(root), /Command failed: git/);
});
