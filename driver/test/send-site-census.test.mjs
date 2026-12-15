import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {audit, buildCensus, classification, collectSources, loadSnapshots, packageSnapshots, snapshot, writeSnapshots} from '../test-support/send-site-census.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sources = collectSources(root);
const census = buildCensus(root, sources);
const reviewed = loadSnapshots();
const host = sources.has('driver/src/mind-hosts.mjs') ? 'driver/src/mind-hosts.mjs' : 'driver/src/agent-session.mjs';
function mutate(changes) {
  const modified = new Map(sources);
  for (const [file, suffix] of Object.entries(changes)) modified.set(file, (modified.get(file) ?? '') + '\n' + suffix);
  return buildCensus(root, modified);
}
function rejected(c, expression) {
  const errors = audit(c, reviewed);
  assert(errors.some(error => expression.test(error)), errors.join('\n'));
}

test('cached source analysis rechecks bytes, graph, filesystem and caller isolation', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'census-cache-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const file = 'driver/src/cache-entry.mjs';
  const target = 'driver/src/cache-child.mjs';
  fs.mkdirSync(path.join(directory, 'driver/src'), {recursive: true});
  const bytes = Buffer.from('export const value = () => socket.send("a");');
  const input = new Map([[file, bytes]]);
  const original = buildCensus(directory, input);
  const expected = snapshot(original);
  original.modules.get(file).calls[0].callee = 'poisoned';
  original.modules.get(file).imports.push({specifier: './fake.mjs'});
  assert.deepEqual(snapshot(buildCensus(directory, input)), expected);
  bytes[bytes.indexOf('"a"') + 1] = 'b'.charCodeAt(0);
  assert.notDeepEqual(snapshot(buildCensus(directory, input)), expected);
  input.set(file, 'import "./cache-child.mjs";');
  assert(buildCensus(directory, input).errors.some(e => e.includes('missing local import')));
  fs.writeFileSync(path.join(directory, target), 'export const value = 1;');
  const admitted = buildCensus(directory, input);
  assert.deepEqual(admitted.errors, []);
  assert(admitted.reachable.has(target));
  fs.writeFileSync(path.join(directory, target), 'import "../test/fake.mjs";');
  input.set('driver/test/fake.mjs', 'export const fake = 1;');
  assert(buildCensus(directory, input).errors.some(e => e.includes('product reaches fixture-only')));
  fs.unlinkSync(path.join(directory, target));
  assert(buildCensus(directory, input).errors.some(e => e.includes('missing local import')));
  input.set(file, 'export const broken = ;');
  assert(buildCensus(directory, input).errors.some(e => e.includes('AST parse failed')));
  input.set(file, 'export const value = 1;');
  assert.deepEqual(buildCensus(directory, input).errors, []);
});

function temporarySnapshots(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'send-site-census-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  return pathToFileURL(directory + path.sep);
}

test('package snapshots round-trip every reviewed identity and isolate package edits', t => {
  const directory = temporarySnapshots(t);
  writeSnapshots(reviewed, directory);
  assert.deepEqual(loadSnapshots(directory), reviewed);
  const packages = packageSnapshots(reviewed);
  assert.deepEqual(fs.readdirSync(directory).sort(), Object.keys(packages).map(name => name + '.json').sort());
  const before = new Map(fs.readdirSync(directory).map(name => [name, fs.readFileSync(new URL(name, directory), 'utf8')]));
  const changed = structuredClone(reviewed);
  changed[host].callCount++;
  writeSnapshots(changed, directory);
  assert.deepEqual(fs.readdirSync(directory).filter(name => fs.readFileSync(new URL(name, directory), 'utf8') !== before.get(name)), ['driver.json']);
  assert(audit(census, loadSnapshots(directory)).some(error => error === `unreviewed calls: ${host}`));
  writeSnapshots(reviewed, directory);
  assert.deepEqual(loadSnapshots(directory), reviewed);
});

test('missing package, missing module and stale module remain audit failures', t => {
  const directory = temporarySnapshots(t);
  writeSnapshots(reviewed, directory);
  fs.unlinkSync(new URL('driver.json', directory));
  assert(audit(census, loadSnapshots(directory)).some(error => error === `unreviewed module/capabilities: ${host}`));
  const changed = structuredClone(reviewed);
  delete changed[host];
  changed['driver/src/census-removed.mjs'] = reviewed[host];
  writeSnapshots(changed, directory);
  const errors = audit(census, loadSnapshots(directory));
  assert(errors.includes(`unreviewed module/capabilities: ${host}`));
  assert(errors.includes('reviewed module removed: driver/src/census-removed.mjs'));
  fs.writeFileSync(new URL('obsolete.json', directory), '{}\n');
  writeSnapshots(reviewed, directory);
  assert(!fs.existsSync(new URL('obsolete.json', directory)));
});

test('snapshot loader rejects misplaced/duplicated modules, malformed JSON and symlinks', t => {
  const directory = temporarySnapshots(t);
  const target = new URL('connector.json', directory);
  fs.writeFileSync(target, JSON.stringify({[host]: reviewed[host]}));
  assert.throws(() => loadSnapshots(directory), /misplaced census module/);
  fs.writeFileSync(new URL('driver.json', directory), JSON.stringify({[host]: reviewed[host]}));
  assert.throws(() => loadSnapshots(directory), /misplaced census module/);
  for (const text of ['{', 'null', '[]']) {
    fs.writeFileSync(target, text);
    assert.throws(() => loadSnapshots(directory));
  }
  fs.unlinkSync(target);
  fs.symlinkSync(new URL('driver.json', directory), target);
  assert.throws(() => loadSnapshots(directory), /invalid census snapshot file/);
  assert.throws(() => packageSnapshots({'../escape.mjs': {}}), /invalid census module path/);
});

test('AST census admits only exact reviewed module, invocation and import identities', () => {
  assert.deepEqual(audit(census, reviewed), []);
  assert(census.modules.size > 100, 'scan unexpectedly omitted product/fixture trees');
  for (const directory of ['driver/', 'connector/', 'minds/']) assert([...census.modules.keys()].some(file => file.startsWith(directory)));
  for (const file of ['driver/bin/craftmax-drive.mjs', 'driver/bin/craftmax-mcp.mjs', 'driver/examples/answer-owner.mjs']) {
    assert(census.reachable.has(file), `missing product root ${file}`);
  }
});

test('offline roleplay evals stay exact-inventoried and product-unreachable', () => {
  for (const name of ['run', 'roleplay-cases', 'author-roleplay-recordings']) {
    const file = `evals/redteam/${name}.mjs`;
    assert.equal(census.modules.get(file)?.classification, 'fixture-only', file);
    assert(!census.reachable.has(file), file);
    assert(reviewed[file], `missing exact inventory: ${file}`);
    rejected(mutate({[file]: 'export const escaped = socket => socket.send("unreviewed");'}), /unreviewed calls:/);
    const changed = mutate({[host]: `import '../../${file}';`});
    assert(audit(changed, snapshot(changed)).some(e => e === `product reaches fixture-only: ${host} -> ${file}`));
  }
});

for (const file of ['evals/replay/action-audit.mjs', 'evals/replay/goal-audit.mjs'])
test(`offline audit stays exact-inventoried and product-unreachable: ${file}`, () => {
  assert.equal(census.modules.get(file)?.classification, 'fixture-only');
  assert(!census.reachable.has(file));
  assert(reviewed[file], `missing exact inventory: ${file}`);
  rejected(mutate({[file]: 'export const escaped = socket => socket.send("unreviewed");'}), /unreviewed calls: evals\/replay\/(?:action|goal)-audit\.mjs/);
  const changed = mutate({[host]: `import '../../${file}';`});
  assert(audit(changed, snapshot(changed)).some(e => e === `product reaches fixture-only: ${host} -> ${file}`));
});

test('retained Paper state-ingress collectors stay exact-inventoried and product-unreachable', () => {
  for (const name of ['contract', 'paper', 'proxy']) {
    const file = `evals/stories/product-state-ingress-${name}.mjs`;
    assert.equal(census.modules.get(file)?.classification, 'fixture-only', file);
    assert(!census.reachable.has(file), file);
    assert(reviewed[file], `missing exact inventory: ${file}`);
    const changed = mutate({[host]: `import '../../${file}';`});
    assert(audit(changed, snapshot(changed)).some(e => e.includes('product reaches fixture-only:')));
    rejected(mutate({[file]: 'export const escaped = socket => socket.send("unreviewed");'}), /unreviewed calls:/);
  }
});

test('cogent pack and exact vendored parser bytes stay inventoried without admitting new senders', () => {
  for (const file of ['skills/cogent/policy.mjs', 'skills/cogent/runner.mjs', 'skills/cogent/schema.mjs', 'skills/cogent/homestead.js', 'skills/cogent/sort-chests.js']) {
    assert(reviewed[file], `missing in-repo pack inventory: ${file}`);
    assert(census.reachable.has(file), 'standalone policy CLI must root its runtime closure');
  }
  const vendor = 'skills/cogent/vendor/acorn.mjs';
  assert.equal(census.modules.get(vendor).classification, 'reviewed-dependency');
  rejected(mutate({[vendor]: 'export const escaped = socket => socket.send("raw");'}), /unreviewed executable AST: skills\/cogent\/vendor\/acorn.mjs/);
  rejected(mutate({'skills/cogent/runner.mjs': 'export const escaped = socket => socket.send("raw");'}), /unreviewed calls: skills\/cogent\/runner.mjs/);
});

test('standalone cogent policy rejects privileged fixtures even after snapshot refresh', () => {
  const fake = mutate({ 'skills/cogent/policy.mjs': "import './tests/fake-aide.mjs';" });
  assert(audit(fake, snapshot(fake)).some(e => e.includes('product reaches fixture-only:')));
  for (const file of ['skills/cogent/homestead.js', 'skills/cogent/sort-chests.js']) {
    const changed = mutate({ [file]: "import './tests/sort-chests-fixture.mjs';" });
    assert(audit(changed, snapshot(changed)).some(e => e.includes('product reaches fixture-only:')));
  }
  // The alternate survival dialect has been removed; keep the same fence
  // exercised against the existing privileged fake instead of dead imports.
  assert.equal(classification('skills/cogent/tests/fake-aide.mjs'), 'fixture-only');
  assert(!census.reachable.has('skills/cogent/tests/fake-aide.mjs'));
  for (const file of ['skills/cogent/policy.mjs', 'skills/cogent/tests/fixture.mjs', 'skills/cogent/tests/survival-fixture.mjs']) {
    const changed = mutate({ [file]: 'import "' + (file.includes('/tests/') ? '../../../' : '../../') + 'driver/src/rcon.mjs";' });
    assert(audit(changed, snapshot(changed)).some(e => e.includes('product reaches fixture-only:')));
  }
  for (const file of ['skills/cogent/tests/fixture.mjs', 'skills/cogent/tests/survival-fixture.mjs']) {
    assert.equal(census.modules.get(file).classification, 'reviewed-simulation');
    assert(census.reachable.has(file));
  }
});

test('vendored parser digest distinguishes original bytes with identical UTF-8 decoding', () => {
  const vendor = 'skills/cogent/vendor/acorn.mjs';
  const a = Buffer.concat([Buffer.from('// '), Buffer.from([0x80]), Buffer.from('\nexport const parser = 1;')]);
  const b = Buffer.from(a); b[3] = 0x81;
  assert.equal(a.toString('utf8'), b.toString('utf8'));
  const digest = bytes => buildCensus(root, new Map([[vendor, bytes]])).modules.get(vendor).executableSignature;
  assert.notEqual(digest(a), digest(b));
  assert.equal(digest(a), createHash('sha256').update(a).digest('hex'));
  const bytes = fs.readFileSync(new URL('../../skills/cogent/vendor/acorn.mjs', import.meta.url));
  assert.equal(census.modules.get(vendor).executableSignature, createHash('sha256').update(bytes).digest('hex'), 'import closure retains raw bytes');
  assert(Buffer.isBuffer(sources.get(host)), 'root collection retains raw bytes too');
});

test('vendored parser dependency edges retain fixture fences after snapshot refresh', () => {
  const vendor = 'skills/cogent/vendor/acorn.mjs';
  for (const edge of [
    'import "../../../examples/coglet-companion/product_smoke.mjs";',
    'export * from "../../../examples/coglet-companion/product_smoke.mjs";',
    'if (false) import("../../../examples/coglet-companion/product_smoke.mjs");',
    'if (false) require("../../../examples/coglet-companion/product_smoke.mjs");',
  ]) {
    const changed = mutate({ [host]: 'import "../../skills/cogent/vendor/acorn.mjs";', [vendor]: edge });
    assert(changed.reachable.has(vendor));
    assert(changed.reachable.has('examples/coglet-companion/product_smoke.mjs'));
    assert(audit(changed, snapshot(changed)).some(e => e.includes('product reaches fixture-only:')));
  }
});

test('retired relay gateway is absent from the product census', () => {
  assert(![...census.modules.keys()].some(file => file.startsWith('connector/gateway/')));
});

test('browser voice runtime is inventoried as product ingress, Java bridge fixture stays unreachable', () => {
  for (const file of ['connector/voice/client.js', 'connector/voice/run.mjs', 'connector/voice/sidecar.mjs']) {
    assert.equal(census.modules.get(file)?.classification, 'reviewed-runtime');
    assert(census.reachable.has(file), `missing voice product root ${file}`);
  }
  assert.equal(census.modules.get('connector/test-support/voice-java.mjs')?.classification, 'fixture-only');
  assert(!census.reachable.has('connector/test-support/voice-java.mjs'));
});

test('village voice ingress is reviewed and cannot acquire disposable fixture capabilities', () => {
  for (const name of ['client','duplex','provider','routing','server','spatial','turns','village-host']) {
    const file=`examples/voice-companion/${name}.mjs`;
    assert.equal(census.modules.get(file)?.classification,'reviewed-runtime');
    assert(census.reachable.has(file));
  }
  const changed=mutate({'examples/voice-companion/village-host.mjs':'import "../demo-village.mjs";'});
  assert(audit(changed,snapshot(changed)).some(e=>e.includes('product reaches fixture-only:')));
});

test('hostile fixtures and legacy callback runtimes remain inventoried but product-unreachable', () => {
  for (const file of ['driver/test-support/fixture-client.mjs', 'driver/conformance/talk.test.mjs',
    'connector/runtime/fixture.mjs', 'minds/memory/index.js', 'minds/memory/recovery.js',
    'minds/memory/custody.js', 'connector/reference/job-custody.mjs', 'minds/villager/runtime.js', 'minds/villager/crowd-runtime.js']) {
    const module = census.modules.get(file);
    assert(module, `missing ${file}`);
    assert(['fixture-only', 'legacy-callback'].includes(module.classification));
    assert(module.calls.length, `fixture capability disappeared from census: ${file}`);
    assert(!census.reachable.has(file), `product reaches ${file}`);
  }
  for (const file of [
    'evals/counterfactual/author-trial-fixtures.mjs', 'evals/counterfactual/trial-paper.mjs',
    'evals/counterfactual/trial-requests.mjs', 'evals/counterfactual/trial-world.mjs',
    'evals/counterfactual/trials.mjs', 'evals/counterfactual/verify-evidence.mjs',
    'evals/jobs/audited-world.mjs', 'evals/jobs/isolated-paper.mjs', 'evals/jobs/observed-world.mjs', 'evals/jobs/spawn-position.mjs',
    'evals/replay/world.mjs', 'evals/replay/record-world.mjs',
  ]) {
    assert.equal(census.modules.get(file)?.classification, 'fixture-only', file);
    assert(!census.reachable.has(file), `product reaches counterfactual fixture ${file}`);
  }
  assert(census.modules.get('minds/core/index.js').classification === 'pure-reducer');
  assert(census.modules.get('minds/programs/index.js').classification === 'pure-reducer');
});

test('product away host imports only the pure policy; legacy callback host remains unreachable',()=>{
  assert.equal(census.modules.get('minds/away/index.js').classification,'pure-reducer');
  assert(census.reachable.has('minds/away/index.js'));
  assert(census.reachable.has('driver/src/away-build-host.mjs'));
  assert.equal(census.modules.get('minds/away/runtime.js').classification,'legacy-callback');
  assert(!census.reachable.has('minds/away/runtime.js'));
  rejected(mutate({'minds/away/index.js':'export const escapedAway = send => send({kind:"mc.reply"});'}), /unreviewed calls: minds\/away\/index.js/);
});

test('staff village builder remains fixture-only and product-unreachable',()=>{
  const file='packs/demo-town/build-village.mjs';
  assert.equal(census.modules.get(file).classification,'fixture-only');
  assert(!census.reachable.has(file));
});

test('Flying Squid opt-in smoke stays fixture-only, inventoried, and product-unreachable', () => {
  const file = 'driver/flying-squid/run.mjs';
  assert.equal(classification(file), 'fixture-only');
  assert.equal(census.modules.get(file)?.classification, 'fixture-only');
  assert(!census.reachable.has(file));
  assert.equal(reviewed[file]?.classification, 'fixture-only');
  const changed = mutate({[host]: `import '../../${file}';`});
  assert(changed.errors.some(e => e.includes('product reaches fixture-only:')));
  assert(audit(changed, snapshot(changed)).some(e => e.includes('product reaches fixture-only:')));
});

for(const file of ['examples/demo-village.mjs','examples/village-model.mjs','examples/quickstart-sidecar.mjs','examples/village-presence.mjs'])
  test(`disposable village host is graph-fenced even after snapshot refresh: ${file}`,()=>{
    assert.equal(census.modules.get(file).classification,'fixture-only');
    assert(!census.reachable.has(file));
    const changed=mutate({[host]:`import '../../${file}';`});
    assert(changed.errors.some(e=>e.includes('product reaches fixture-only:')));
    assert(audit(changed,snapshot(changed)).some(e=>e.includes('product reaches fixture-only:')));
  });

test('recorded Pi transport is fixture-only and cannot enter a product host',()=>{
  const file='connector/paper/deck-recorded-pi.mjs';
  assert.equal(census.modules.get(file)?.classification,'fixture-only');
  assert(!census.reachable.has(file));
  assert(reviewed[file], 'missing recorded transport inventory');
  const changed=mutate({[host]:`import '../../${file}';`});
  assert(audit(changed,snapshot(changed)).some(e=>e.includes('product reaches fixture-only:')));
});

test('Command Deck stays inventoried and product-unreachable even after snapshot refresh',()=>{
  for(const name of ['native-deck','native-models','run','controls','helper-spawn','sidecar','ui','ui-styles','ui-chat','ui-telemetry','ui-settings','ui-running','ui-messages','ui-dom','voice','voice-ui','voice-session','duplex-ui','outcome']) {
    const file=`examples/flightdeck/${name}.mjs`;
    assert.equal(census.modules.get(file)?.classification,'fixture-only',file);
    assert(!census.reachable.has(file),file);
    const changed=mutate({[host]:`import '../../${file}';`});
    assert(audit(changed,snapshot(changed)).some(e=>e.includes('product reaches fixture-only:')));
  }
});

test('native PTT companion stays fixture-only and product-unreachable after snapshot refresh',()=>{
  for(const name of ['client','companion','process','state','instance','reconnect']) {
    const file=`examples/macos-ptt/${name}.mjs`;
    assert.equal(census.modules.get(file)?.classification,'fixture-only',file);
    assert(!census.reachable.has(file),file);
    assert(reviewed[file],`missing exact inventory: ${file}`);
    const changed=mutate({[host]:`import '../../${file}';`});
    assert(audit(changed,snapshot(changed)).some(e=>e.includes('product reaches fixture-only:')));
  }
});

test('build-quality judge modules remain exact reviewed fixtures, never product capabilities', () => {
  const names = ['calibration.mjs', 'calibration/generate-judge.mjs', 'judge-policy.mjs', 'judge.mjs', 'scoring.mjs'];
  for (const name of names) {
    const file = `evals/build-quality/${name}`;
    assert.equal(census.modules.get(file)?.classification, 'fixture-only', file);
    assert(!census.reachable.has(file), file);
    assert(reviewed[file], `missing judge fixture inventory: ${file}`);
  }
  const changed = mutate({[host]: "import '../../evals/build-quality/calibration.mjs';"});
  assert(audit(changed, snapshot(changed)).some(error => error.includes('product reaches fixture-only:')));
  rejected(mutate({'evals/build-quality/judge.mjs': 'export const escapedJudge = send => send("raw");'}), /unreviewed calls: evals\/build-quality\/judge.mjs/);
});

test('native host and router remain inventoried while native smoke is product-unreachable', () => {
  for (const file of ['examples/flightdeck/coglet-host.mjs', 'examples/flightdeck/coglet-router.mjs']) {
    assert.equal(census.modules.get(file)?.classification, 'reviewed-runtime', file);
    assert(census.reachable.has(file), file);
    assert(reviewed[file], `missing native inventory: ${file}`);
    rejected(mutate({[file]: 'export const escapedNative = socket => socket.send("raw");'}), /unreviewed calls:/);
  }
  const file = 'examples/coglet-companion/host_smoke.mjs';
  assert.equal(census.modules.get(file)?.classification, 'fixture-only');
  assert(!census.reachable.has(file));
  assert(reviewed[file], 'missing native smoke inventory');
  const changed = mutate({[host]: `import '../../${file}';`});
  assert(audit(changed, snapshot(changed)).some(error => error.includes('product reaches fixture-only:')));
});

test('native product stays reviewed ingress and rejects fixture or dynamic capability routes after refresh', () => {
  const file = 'examples/flightdeck/native-product.mjs';
  assert.equal(census.modules.get(file)?.classification, 'reviewed-runtime');
  assert(census.reachable.has(file), 'native product must remain a product root');
  assert(reviewed[file], 'missing exact native product inventory');
  for (const dependency of ['examples/flightdeck/coglet-host.mjs', 'examples/flightdeck/fsf-body.mjs']) {
    assert(census.reachable.has(dependency), `missing native product dependency: ${dependency}`);
  }
  rejected(mutate({[file]: 'export const escapedProduct = socket => socket.send("raw");'}),
    /unreviewed calls: examples\/flightdeck\/native-product.mjs/);
  const dynamic = mutate({[file]: 'export const escapedImport = moduleName => import(moduleName);'});
  assert(audit(dynamic, snapshot(dynamic)).some(error => error.includes(`product unresolved dynamic import: ${file}:`)));
  for (const fixture of ['examples/coglet-companion/product_smoke.mjs', 'driver/src/rcon.mjs']) {
    const changed = mutate({[file]: `import '../../${fixture}';`});
    assert(audit(changed, snapshot(changed)).some(error => error.includes('product reaches fixture-only:') && error.includes(fixture)));
  }
});

test('native product smoke is exactly inventoried as a fixture, not a directory-wide exemption', () => {
  const file = 'examples/coglet-companion/product_smoke.mjs';
  assert.equal(census.modules.get(file)?.classification, 'fixture-only');
  assert(!census.reachable.has(file), 'authored smoke must not become product ingress');
  assert(reviewed[file], 'missing exact product smoke inventory');
  assert.equal(classification('examples/coglet-companion/product.mjs'), 'reviewed-runtime');
  assert.equal(classification('examples/coglet-companion/product_smoke_extra.mjs'), 'reviewed-runtime');
  rejected(mutate({[file]: 'export const escapedSmoke = socket => socket.send("raw");'}),
    /unreviewed calls: examples\/coglet-companion\/product_smoke.mjs/);
});

test('load capture and stop-probe send sites remain fixture-only and product-unreachable', () => {
  for (const file of ['ops/load/capture.mjs', 'ops/load/fleet.mjs']) {
    const module = census.modules.get(file);
    assert(module, `missing ${file}`);
    assert.equal(module.classification, 'fixture-only');
    assert(!census.reachable.has(file), `product reaches ${file}`);
  }
  assert.deepEqual(census.modules.get('ops/load/fleet.mjs').calls
    .filter(call => ['ws.send', 'e.latest.send', 'observed.act'].includes(call.callee))
    .map(call => call.callee).sort(), ['e.latest.send', 'observed.act', 'ws.send']);
});

test('mutation: raw socket send added to existing concrete host is rejected', () => {
  rejected(mutate({[host]: 'export const injectedRawSend = ws => ws.send("raw text");'}), /unreviewed calls:/);
});

test('mutation: raw send in a brand-new unimported product module is rejected', () => {
  rejected(mutate({'driver/src/census-new-sender.mjs': 'export const bypass = transport => transport.send("raw");'}), /unreviewed module\/capabilities: driver\/src\/census-new-sender/);
});

test('mutation: new raw callback with an innocuous alias is rejected', () => {
  rejected(mutate({[host]: 'export function newCallback(effect) { return effect({kind:"mc.reply",payload:{text:"raw"}}); }'}), /unreviewed calls:/);
});

test('mutation: computed and optional send are discovered, not hidden by spelling', () => {
  const changed = mutate({[host]: 'export const obfuscated = ws => ws?.["se" + "nd"]?.("raw");'});
  assert(changed.modules.get(host).calls.some(call => call.callee === 'ws[?]'));
  rejected(changed, /unreviewed calls:/);
});

test('mutation: callback capability export without a new invocation is rejected', () => {
  rejected(mutate({[host]: 'export const rawCapability = globalThis.transport;'}), /unreviewed executable AST:/);
});

test('mutation: a pure reducer acquires a send callback', () => {
  rejected(mutate({'minds/core/index.js': 'export function escapedReducer(send) { send({kind:"mc.reply"}); }'}), /unreviewed calls: minds\/core\/index.js/);
});

test('discovery stays a reachable pure reducer with no imports and fences new effects', () => {
  const file = 'minds/core/discovery.js';
  assert.equal(census.modules.get(file).classification, 'pure-reducer');
  assert(census.reachable.has(file));
  assert.deepEqual(census.modules.get(file).imports, []);
  rejected(mutate({[file]: 'export const escapedDiscovery = transport => transport.send("raw");'}), /unreviewed calls: minds\/core\/discovery.js/);
});

test('mutation: duplicate of an existing invocation cannot reuse a reviewed signature', () => {
  const file = 'driver/src/mesh.mjs';
  rejected(mutate({[file]: 'export const duplicateRoute = (connection,op,body,args,options) => connection.act(op,body,args,options);'}), /unreviewed calls:/);
});

// These use census.errors alone, NOT snapshot mismatch. Even a misguided snapshot
// refresh must not admit a product -> fixture or unresolved-dynamic route.
for (const [name, text] of [
  ['static import', 'import "../test-support/fixture-client.mjs";'],
  ['dynamic literal import', 'export const routeFixture = () => import("../test-support/fixture-client.mjs");'],
  ['dynamic folded-string import', 'export const routeFixture = () => import("../test-support/" + "fixture-client.mjs");'],
  ['export-all', 'export * from "../test-support/fixture-client.mjs";'],
  ['named re-export', 'export {Connector as leakedConnector} from "../test-support/fixture-client.mjs";'],
  ['require import', 'export const routeFixture = () => require("../test-support/fixture-client.mjs");'],
]) test(`mutation: product ${name} into hostile fixture is graph-rejected`, () => {
  const changed = mutate({[host]: text});
  assert(changed.errors.some(error => /product reaches fixture-only:/.test(error)), changed.errors.join('\n'));
});

test('mutation: transitive new-module re-export route into fixture is graph-rejected', () => {
  const changed = mutate({
    [host]: 'export * from "../../minds/census-intermediate.js";',
    'minds/census-intermediate.js': 'export * from "../driver/test-support/fixture-client.mjs";',
  });
  assert(changed.errors.some(error => /product reaches fixture-only:.* -> minds\/census-intermediate.js -> driver\/test-support\/fixture-client.mjs/.test(error)));
});

test('mutation: non-literal dynamic import fails closed for product closure', () => {
  const changed = mutate({[host]: 'export const unknownRoute = moduleName => import(moduleName);'});
  assert(changed.errors.some(error => /product unresolved dynamic import:/.test(error)));
});

for (const runtime of ['villager/runtime.js', 'villager/crowd-runtime.js', 'away/runtime.js']) test(`mutation: importing legacy callback ${runtime} fails independently of snapshot`, () => {
  const changed = mutate({[host]: `export * from "../../minds/${runtime}";`});
  assert(changed.errors.some(error => /product reaches legacy-callback:/.test(error)));
});

test('mutation: unparseable source fails closed rather than disappearing', () => {
  rejected(mutate({'driver/src/census-invalid.mjs': 'export function {'}), /AST parse failed:/);
});

test('control: comments, whitespace and comment send/import decoys do not alter identities', () => {
  const changed = mutate({[host]: '\n// ws.send("raw"); import("../test-support/fixture-client.mjs");\n'});
  assert.deepEqual(audit(changed, snapshot(census)), []);
});

test('control: raw fixture sends still exist and are allowed in isolated fixture graph', () => {
  const fixture = census.modules.get('driver/test-support/fixture-client.mjs');
  assert(fixture.calls.some(call => /send/.test(call.callee)), 'raw negative-control sender must be retained');
  assert(!census.reachable.has(fixture.file));
});