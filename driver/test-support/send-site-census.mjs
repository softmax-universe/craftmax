// Reviewed static capability fence, NOT a sandbox for adversarial JavaScript.
// Every invocation (including callbacks/aliases), constructor, tagged template,
// and import/re-export is AST-discovered. Exact identities are review snapshots;
// names such as `send` are only labels, never the enforcement boundary.
// Scope: repository JS under driver/connector/minds plus local import closure.
// Dependencies, package export/import maps, embedded source strings, native code
// and runtime object identity are outside this static review fence. Dynamic
// imports in product closure must resolve statically; arbitrary hostile JS,
// monkeypatching or an attacker editing this test/snapshot are not sandboxed.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
function parser() {
  try { return require('acorn'); } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  // Node 22+ ships Acorn. No dependency installation, network, regex parser,
  // or permissive fallback. A Node release removing it fails explicitly.
  const source = process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
  if (!source) throw new Error('send census needs installed or Node-bundled Acorn');
  const exports = {};
  vm.runInNewContext(source, {exports, module: {exports}}, {filename: 'node-bundled-acorn.js'});
  return exports;
}
const acorn = parser();
export const parserVersion = acorn.version;
const extensions = /\.(?:mjs|cjs|js)$/;
const sourceDirectories = ['driver', 'connector', 'minds', 'evals', 'ops', 'examples', 'sdk/js'];
const fixtureTools = new Set([
  'driver/src/owner.mjs', 'driver/src/rcon.mjs',
  'driver/src/rawws.mjs', 'driver/src/faultproxy.mjs',
  'packs/demo-town/build-village.mjs',
  // Explicit opt-in disposable village host/provider, not a product mind host.
  'examples/demo-village.mjs', 'examples/village-model.mjs',
  'examples/quickstart-sidecar.mjs', 'examples/village-presence.mjs',
  // Explicit trusted local protocol demo and offline benchmark, never product ingress.
  'examples/aide-fast-loop/start.mjs', 'examples/aide-fast-loop/worker.mjs',
  'examples/aide-fast-loop/bench.mjs', 'examples/aide-fast-loop/offline.mjs',
  'examples/aide-fast-loop/session.mjs', 'examples/aide-fast-loop/policy.mjs',

  // Owned FL-3 Paper/transport benchmark; never a product policy or inference backend.
  'examples/aide-fast-loop/launch.mjs', 'examples/aide-fast-loop/benchmark.mjs',
  'examples/aide-fast-loop/relay.mjs',
  'examples/aide-fast-loop/daemon.mjs', 'examples/aide-fast-loop/verify-minecraft-bridge.mjs',
  'examples/aide-fast-loop/processes.mjs',
  // Trusted-local Command Deck composition and observability; never imported
  // by the embedded product runtime or an alternate wire authority.
  'examples/aide-command-deck/native-deck.mjs', 'examples/aide-command-deck/native-models.mjs',
  'examples/aide-command-deck/native-conversation.mjs',
  'examples/aide-command-deck/run.mjs', 'examples/aide-command-deck/run-v4.mjs', 'examples/aide-command-deck/controls.mjs',
  'examples/aide-command-deck/relay.mjs', 'examples/aide-command-deck/sidecar.mjs',
  'examples/aide-command-deck/ui.mjs', 'examples/aide-command-deck/factory.mjs',
  'examples/aide-command-deck/voice.mjs', 'examples/aide-command-deck/voice-ui.mjs',
  'examples/aide-command-deck/voice-session.mjs', 'examples/aide-command-deck/duplex-ui.mjs',
  'examples/aide-command-deck/outcome.mjs', 'examples/aide-command-deck/hud.mjs',
  'examples/aide-command-deck/ui-styles.mjs', 'examples/aide-command-deck/ui-chat.mjs',
  'examples/aide-command-deck/ui-telemetry.mjs', 'examples/aide-command-deck/ui-settings.mjs',
  'examples/aide-command-deck/ui-running.mjs', 'examples/aide-command-deck/ui-messages.mjs',
  'examples/aide-command-deck/ui-dom.mjs',
  'examples/aide-command-deck/ui-models.mjs', 'examples/aide-command-deck/model-settings.mjs',
  'examples/aide-command-deck/activity.mjs',
  'examples/aide-command-deck/watchdog.mjs', 'examples/aide-command-deck/watchdog-control.mjs',
  'examples/aide-command-deck/watchdog-control-coglet.mjs',
  // Opt-in native input companion for the local Command Deck, not product ingress.
  'examples/macos-ptt/client.mjs', 'examples/macos-ptt/companion.mjs',
  'examples/macos-ptt/process.mjs', 'examples/macos-ptt/state.mjs',
  'examples/macos-ptt/playback.mjs',
  'examples/macos-ptt/instance.mjs', 'examples/macos-ptt/reconnect.mjs',
  // Opt-in disposable Coglet integration; dynamic sibling imports, local peer,
  // RCON setup/observation. Exact files only; product closure may not reach them.
  'examples/cogent-e2e/run.mjs', 'examples/cogent-e2e/live.mjs',
  'examples/cogent-e2e/offline.mjs', 'examples/cogent-e2e/aide-loopback.mjs',
  'examples/cogent-e2e/demo-scenarios.mjs', 'examples/cogent-e2e/support.mjs',
  // Actual native guest smoke owns disposable local state, never product ingress.
  'examples/coglet-companion/host_smoke.mjs',
  'examples/coglet-companion/product_smoke.mjs',


]);
const legacy = new Set(['minds/memory/index.js', 'minds/memory/recovery.js', 'minds/memory/custody.js', 'connector/reference/job-custody.mjs', 'minds/away/runtime.js', 'minds/villager/runtime.js', 'minds/villager/crowd-runtime.js']);
const pureDirs = ['minds/core/', 'minds/programs/', 'minds/instructions/', 'minds/replies/', 'minds/menu/', 'minds/basement-owner/', 'minds/basement-mesh/'];
const pureExceptions = new Set(['minds/programs/measure.js']);
export function classification(file) {
  // Exact I/O-free world models used by runtime synthesis, not test runners or
  // privileged fixture hosts. Their AST/calls/imports remain fully snapshotted.
  if (['skills/cogent/tests/fixture.mjs', 'skills/cogent/tests/survival-fixture.mjs'].includes(file)) return 'reviewed-simulation';
  if (file.startsWith('skills/cogent/tests/')) return 'fixture-only';
  if (/(?:^|\/)(?:test|test-support|conformance|spike|bench|demo|paper)(?:\/|$)/.test(file)
      || /\.test\.[cm]?js$/.test(file)
      || /(?:^|\/)[^/]*fixture[^/]*\.[cm]?js$/.test(file)
      || /^(?:evals|ops|docs)\//.test(file) || fixtureTools.has(file)
      || ['minds/wasm/aide-policy.mjs', 'minds/wasm/record-aide.mjs'].includes(file)) return 'fixture-only';
  if (legacy.has(file)) return 'legacy-callback';
  if (['minds/villager/crowd.js', 'minds/away/index.js', 'examples/aide-command-deck/face-presence.mjs'].includes(file)) return 'pure-reducer';
  if (pureDirs.some(dir => file.startsWith(dir)) && !pureExceptions.has(file)) return 'pure-reducer';
  if (file.startsWith('driver/kit/')) return 'reviewed-tooling';
  return 'reviewed-runtime';
}
function entry(file) {
  return classification(file) !== 'fixture-only' && (
    /^driver\/(?:src|bin|examples)\//.test(file) || /^examples\//.test(file)
    || /^connector\/[^/]+\.[cm]?js$/.test(file)
    || /^connector\/(?:runtime|voice|gateway)\//.test(file)
    || file === 'skills/cogent/policy.mjs');
}
// Check ancestors too: a tracked directory replaced by a symlink must not turn
// Git's safe path inventory into a read outside the checkout.
function refuseSymlinks(root, file) {
  let current = root;
  for (const part of file.split('/')) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`census refuses symlink: ${file}`);
  }
}
export function collectSources(root) {
  const sources = new Map();
  // Git owns enumeration: include untracked source and force-tracked ignored
  // paths, but not ignored local builds/clones (notably native .source trees).
  // NUL delimiters preserve spaces/newlines in paths. Never fall back to a walk.
  const names = execFileSync('git', ['-C', root, 'ls-files', '--cached', '--others',
    '--exclude-standard', '-z', '--', ...sourceDirectories], {maxBuffer: 64 * 1024 * 1024});
  for (const file of [...new Set(names.toString('utf8').split('\0').filter(Boolean))].sort()) {
    try { refuseSymlinks(root, file); }
    catch (error) {
      if (error.code === 'ENOENT') continue; // unstaged deletion, not a module
      throw error;
    }
    if (extensions.test(file)) sources.set(file, fs.readFileSync(path.join(root, file)));
  }
  return sources;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return typeof value === 'bigint' ? String(value) : value;
  return Object.fromEntries(Object.keys(value).sort()
    .filter(key => !['start', 'end', 'loc', 'raw'].includes(key))
    .map(key => [key, canonical(value[key])]));
}
function hash(node) { return createHash('sha256').update(JSON.stringify(canonical(node))).digest('hex'); }
function label(node) {
  if (!node) return '?';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'PrivateIdentifier') return '#' + node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'Super') return 'super';
  if (node.type === 'MetaProperty') return label(node.meta) + '.' + label(node.property);
  if (node.type === 'MemberExpression') return label(node.object) + (node.computed ? '[' + (node.property.value ?? '?') + ']' : '.' + label(node.property));
  return node.type;
}
function literal(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0].value.cooked;
  if (node?.type === 'BinaryExpression' && node.operator === '+') {
    const a = literal(node.left), b = literal(node.right);
    if (a !== undefined && b !== undefined) return a + b;
  }
}
// Cache only source-derived analysis, never resolved targets, classifications or
// reachability. Every build must resolve imports against its own root/sources.
// Exact byte keys notice in-place Buffer edits and preserve dependency digests;
// bounded storage and cloned records prevent callers retaining mutable authority.
const analysisCache = new Map();
const analysisCacheLimit = 2048;
function analyzeSource(bytes, dependency) {
  const digest = createHash('sha256').update(bytes).digest('hex');
  const key = `${dependency}:${digest}`;
  if (analysisCache.has(key)) return structuredClone(analysisCache.get(key));
  let analysis;
  try {
    const ast = acorn.parse(bytes.toString('utf8'), {ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true});
    analysis = {executableSignature: dependency ? digest : hash(ast), calls: [], imports: []};
    function walk(node, context = '<module>') {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const child of node) walk(child, context); return; }
      if (['FunctionDeclaration', 'ClassDeclaration'].includes(node.type) && node.id) context += '/' + node.id.name;
      if (['MethodDefinition', 'PropertyDefinition'].includes(node.type)) context += '/' + label(node.key);
      if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier') context += '/' + node.id.name;
      if (!dependency && ['CallExpression', 'NewExpression', 'TaggedTemplateExpression'].includes(node.type)) {
        analysis.calls.push({context, callee: label(node.callee ?? node.tag), type: node.type, signature: hash(node), line: node.loc.start.line});
      }
      let source, kind;
      if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) && node.source) {
        source = node.source; kind = node.type;
      } else if (node.type === 'ImportExpression') { source = node.source; kind = node.type; }
      else if (node.type === 'CallExpression' && ['require', 'require.resolve', 'import.meta.resolve'].includes(label(node.callee))) {
        source = node.arguments[0]; kind = 'require';
      }
      if (kind) analysis.imports.push({kind, specifier: literal(source) ?? '<unresolved-dynamic>', signature: hash(node), line: node.loc.start.line});
      for (const [name, child] of Object.entries(node)) if (!['loc', 'start', 'end'].includes(name) && child && typeof child === 'object') walk(child, context);
    }
    walk(ast);
  } catch (error) { analysis = {error: error.message}; }
  if (analysisCache.size >= analysisCacheLimit) analysisCache.delete(analysisCache.keys().next().value);
  analysisCache.set(key, structuredClone(analysis));
  return analysis;
}
export function buildCensus(root, suppliedSources = collectSources(root)) {
  const sources = new Map(suppliedSources), modules = new Map(), errors = [];
  const pending = [...sources.keys()].sort();
  function resolve(from, specifier) {
    if (specifier === '@softmax/craftmax-client' || specifier.startsWith('@softmax/craftmax-client/')) {
      const prefix = fs.existsSync(path.join(root,'sdk/js/src')) ? 'sdk/js/src/' : 'driver/vendor/client/src/';
      const name = specifier === '@softmax/craftmax-client' ? 'index' : specifier.slice('@softmax/craftmax-client/'.length);
      // Exact owned exports, not an exemption for arbitrary package paths.
      if (!['index','schema','transport','trace','close-diagnostic'].includes(name)) {
        errors.push(`${from}: unknown SDK export: ${specifier}`); return null;
      }
      specifier = path.posix.relative(path.posix.dirname(from), prefix + name + '.mjs');
      if (!specifier.startsWith('.')) specifier = './' + specifier;
    }
    if (!specifier.startsWith('.') && !specifier.startsWith('/')) return null; // package/builtin boundary
    // record-aide copies this fixture beside a published core/ directory.
    const file = ['minds/wasm/aide-policy.mjs','ops/aide-scale/policy.mjs'].includes(from) && specifier === './core/index.js'
      ? 'minds/core/index.js'
      : path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier.split(/[?#]/)[0]));
    if (specifier.startsWith('/') || file.startsWith('../')) { errors.push(`${from}: import escapes repository: ${specifier}`); return null; }
    if (file.split('/').includes('node_modules')) return null;
    if (!extensions.test(file)) {
      if (!file.endsWith('.json')) errors.push(`${from}: unresolved local module kind: ${specifier}`);
      return null;
    }
    if (!sources.has(file)) {
      const full = path.join(root, file);
      if (!fs.existsSync(full)) { errors.push(`${from}: missing local import: ${specifier}`); return null; }
      try { refuseSymlinks(root, file); }
      catch (error) { errors.push(`${from}: symlink import or unreadable local import: ${specifier}: ${error.message}`); return null; }
      sources.set(file, fs.readFileSync(full)); pending.push(file);
    }
    return file;
  }
  for (let index = 0; index < pending.length; index++) {
    const file = pending[index];
    if (modules.has(file)) continue;
    // The pack's vendored parser is a third-party dependency, like npm Acorn.
    // Inventory its complete bytes, not every nested parser invocation (which
    // makes repeated graph mutants quadratic in the generated parser AST).
    // Parse every dependency edge even here: refreshed snapshots must never hide
    // a product -> dependency -> fixture route behind an opaque byte hash.
    const dependency = file === 'skills/cogent/vendor/acorn.mjs';
    const analysis = analyzeSource(sources.get(file), dependency);
    if (analysis.error) { errors.push(`${file}: AST parse failed: ${analysis.error}`); continue; }
    const record = {file, classification: dependency ? 'reviewed-dependency' : classification(file), entry: entry(file),
      executableSignature: analysis.executableSignature, calls: analysis.calls,
      imports: analysis.imports.map(({kind, specifier, signature, line}) => ({kind, specifier,
        target: specifier === '<unresolved-dynamic>' ? null : resolve(file, specifier), signature, line}))};
    modules.set(file, record);
  }
  // Conservative module-level reachability: imports inside dead branches count;
  // both export-from forms and dynamic literal imports are ordinary graph edges.
  const reachable = new Map();
  const queue = [...modules.values()].filter(m => m.entry).map(m => [m.file, [m.file]]);
  for (let index = 0; index < queue.length; index++) {
    const [file, route] = queue[index];
    if (reachable.has(file)) continue;
    reachable.set(file, route);
    const module = modules.get(file);
    if (!module) continue;
    if (['fixture-only', 'legacy-callback'].includes(module.classification)) errors.push(`product reaches ${module.classification}: ${route.join(' -> ')}`);
    for (const edge of module.imports) {
      if (edge.specifier === '<unresolved-dynamic>') errors.push(`product unresolved dynamic import: ${file}:${edge.line}`);
      if (edge.target) queue.push([edge.target, [...route, edge.target]]);
    }
  }
  return {modules, reachable, errors, parserVersion};
}
// All non-test invocations are a conservative superset of send capabilities.
// This intentionally makes benign edits request review too. Never auto-update in
// tests: regenerating the snapshot requires reviewing changed identities/classes.
export function snapshot(census) {
  return Object.fromEntries([...census.modules.values()].filter(m => !/(?:^|\/)test(?:\/|$)|\.test\.[cm]?js$/.test(m.file)
    && !m.file.startsWith('driver/test-support/send-site-census'))
    .sort((a, b) => a.file.localeCompare(b.file)).map(m => [m.file, {
      classification: m.classification,
      executableSignature: m.executableSignature,
      // Digest EVERY invocation identity, not just the human-facing send labels.
      // Keep the latter individually readable without a multi-megabyte snapshot.
      callsSignature: hash(m.calls.map(({line, ...identity}) => identity)),
      callCount: m.calls.length,
      sendSites: m.calls.filter(call => /send|deliver|dispatch|\.act$|fetch|\.chat$|\.write$|\.request$/.test(call.callee))
        .map(({line, ...identity}) => identity),
      imports: m.imports.map(({line, ...identity}) => identity),
    }]));
}
// Storage is sharded by the module's top-level directory, not by its caller.
// Keep the flat snapshot/audit contract so cross-package import graph checks and
// every AST/call/sendSite identity remain independent of the on-disk layout.
export const snapshotDirectory = new URL('./send-site-census/', import.meta.url);
export function packageSnapshots(reviewed) {
  const packages = Object.create(null);
  for (const [file, record] of Object.entries(reviewed)) {
    const [directory, ...rest] = file.split('/');
    if (!/^[a-zA-Z0-9_-]+$/.test(directory) || !rest.length || rest.some(part => !part || part === '.' || part === '..')) {
      throw new Error(`invalid census module path: ${file}`);
    }
    (packages[directory] ??= {})[file] = record;
  }
  return packages;
}
export function loadSnapshots(directory = snapshotDirectory) {
  const reviewed = {};
  for (const item of fs.readdirSync(directory, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!item.isFile() || !/^[a-zA-Z0-9_-]+\.json$/.test(item.name)) {
      throw new Error(`invalid census snapshot file: ${item.name}`);
    }
    const records = JSON.parse(fs.readFileSync(new URL(item.name, directory), 'utf8'));
    if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error(`invalid census snapshot: ${item.name}`);
    const packages = packageSnapshots(records);
    if (Object.keys(packages).some(name => name + '.json' !== item.name)) {
      throw new Error(`misplaced census module in ${item.name}`);
    }
    Object.assign(reviewed, records);
  }
  return reviewed;
}
// Explicit review aid only; tests never regenerate reviewed identities.
export function writeSnapshots(reviewed, directory = snapshotDirectory) {
  const packages = packageSnapshots(reviewed);
  fs.mkdirSync(directory, {recursive: true});
  for (const [name, records] of Object.entries(packages)) {
    const target = new URL(name + '.json', directory);
    const text = JSON.stringify(records, null, 2) + '\n';
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== text) fs.writeFileSync(target, text);
  }
  for (const name of fs.readdirSync(directory)) {
    if (name.endsWith('.json') && !Object.hasOwn(packages, name.slice(0, -5))) fs.unlinkSync(new URL(name, directory));
  }
}
export function audit(census, reviewed) {
  const errors = [...census.errors], actual = snapshot(census);
  for (const file of new Set([...Object.keys(reviewed), ...Object.keys(actual)])) {
    const before = reviewed[file], after = actual[file];
    if (!before) { errors.push(`unreviewed module/capabilities: ${file}`); continue; }
    if (!after) { errors.push(`reviewed module removed: ${file}`); continue; }
    if (before.classification !== after.classification) errors.push(`unreviewed classification: ${file}`);
    // Also fence alias rebinding, callback exports/getters and changes outside
    // invocation subtrees. Whitespace/comments do not affect this AST identity.
    if (before.executableSignature !== after.executableSignature) errors.push(`unreviewed executable AST: ${file}`);
    if (before.callsSignature !== after.callsSignature || before.callCount !== after.callCount) errors.push(`unreviewed calls: ${file}`);
    for (const key of ['sendSites', 'imports']) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
        const prior = new Set(before[key].map(x => JSON.stringify(x)));
        const changed = after[key].filter(x => !prior.has(JSON.stringify(x)));
        errors.push(`unreviewed ${key}: ${file}${changed.length ? ' (' + changed.map(x => x.callee ?? x.specifier).join(', ') + ')' : ' (removed/reordered/duplicated identity)'}`);
      }
    }
  }
  return errors;
}
