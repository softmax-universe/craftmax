import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { SUITES, CLIENT_REQUIRED, validateClientPolicy, loadSuitePlan, formatSuitePlan } from '../conformance/suite-policy.mjs';

const driver = dirname(dirname(fileURLToPath(import.meta.url)));
const readPolicy = () => JSON.parse(readFileSync(join(driver, 'conformance/client-skips.json'), 'utf8'));
const required = ['connection', 'results', 'movement', 'blocks', 'containers', 'reconnect'];
const optional = ['bodies', 'sight', 'talk', 'kill', 'pointing', 'menu', 'villager', 'optional', 'haul', 'build', 'mine', 'limits', 'opening', 'away', 'border', 'golem', 'faults', 'mcp', 'examples', 'wire-log'];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'craftmax-client-policy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'conformance'));
  for (const file of ['run.mjs', 'suite-policy.mjs', 'client-skips.json', 'config.client.json']) {
    copyFileSync(join(driver, 'conformance', file), join(root, 'conformance', file));
  }
  symlinkSync(join(driver, 'src'), join(root, 'src'), 'dir');
  symlinkSync(join(driver, 'kit'), join(root, 'kit'), 'dir');
  for (const suite of SUITES) writeFileSync(join(root, 'conformance', `${suite}.test.mjs`),
    required.includes(suite) ? `import test from 'node:test'; test('${suite} runner sentinel', () => {});\n` :
      `throw new Error('policy-skipped suite ${suite} must not execute');\n`);
  const config = join(root, 'conformance/config.client.json');
  // Dispatch sentinels prove policy only, never request a live player fixture.
  const cfg = JSON.parse(readFileSync(config, 'utf8'));
  delete cfg.fixture;
  writeFileSync(config, JSON.stringify(cfg));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return { root, config,
    setPolicy(p) { writeFileSync(join(root, 'conformance/client-skips.json'), JSON.stringify(p)); },
    run(...args) { return spawnSync(process.execPath, [join(root, 'conformance/run.mjs'), '--config', config, ...args],
      { cwd: tmpdir(), env, encoding: 'utf8', timeout: 10000 }); },
  };
}

function printedSkips(output) {
  return output.split('\n').filter(line => line.startsWith('SKIP '));
}

test('checked-in policy classifies all suites and retains the six acceptance gates', () => {
  assert.deepEqual(CLIENT_REQUIRED, required);
  const policy = readPolicy();
  const checked = validateClientPolicy(policy);
  assert.deepEqual(checked.run, ['connection', 'results', 'movement', 'blocks', 'reconnect', 'containers']);
  assert.deepEqual(checked.skip.map(e => e.suite), optional);
  assert.equal(checked.run.length + checked.skip.length, SUITES.length);
  policy.skip[0].reason = 'caller mutation';
  assert.notEqual(checked.skip[0].reason, 'caller mutation');
});

for (const suite of required) {
  test(`required ${suite} cannot be removed from the client policy`, () => {
    const p = readPolicy(); p.run = p.run.filter(s => s !== suite);
    assert.throws(() => validateClientPolicy(p), /missing required client suite/);
  });
  test(`required ${suite} cannot be relabelled as skipped`, () => {
    const p = readPolicy(); p.run = p.run.filter(s => s !== suite); p.skip.push({ suite, reason: 'not implemented' });
    assert.throws(() => validateClientPolicy(p), /cannot skip required client suite/);
  });
}

for (const [label, mutate, expected] of [
  ['unknown suite', p => p.skip.push({ suite: 'future', reason: 'later' }), /unknown suite/],
  ['duplicate run', p => p.run.push(p.run[0]), /duplicate suite/],
  ['duplicate skip', p => p.skip.push(p.skip[0]), /duplicate suite/],
  ['run/skip overlap', p => p.run.push(p.skip[0].suite), /duplicate suite/],
  ['unclassified shipped suite', p => p.skip.pop(), /unclassified suites/],
  ['empty reason', p => p.skip[0].reason = '', /single-line reason/],
  ['blank reason', p => p.skip[0].reason = '   ', /single-line reason/],
  ['multiline reason', p => p.skip[0].reason = 'reason\nPASS all', /single-line reason/],
  ['terminal control reason', p => p.skip[0].reason = '\u001b[32mPASS', /single-line reason/],
  ['long reason', p => p.skip[0].reason = 'a'.repeat(501), /single-line reason/],
  ['unknown field', p => p.ignore = true, /expected only/],
  ['unknown skip field', p => p.skip[0].ignore = true, /expected only/],
  ['unknown version', p => p.version = 2, /unsupported version/],
  ['unknown profile', p => p.profile = 'reference', /unsupported version/],
  ['non-array run', p => p.run = {}, /must be arrays/],
]) test(`client policy refuses ${label}`, () => {
  const p = readPolicy(); mutate(p); assert.throws(() => validateClientPolicy(p), expected);
});

test('real CLI plan prints exactly the checked-in skip list without running suites or reading tokens', t => {
  const f = fixture(t), r = f.run('--plan', '--proxy');
  assert.equal(r.error, undefined);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /PLAN ONLY - no suites executed; not acceptance evidence/);
  assert.match(r.stdout, /selected suites \(6\): connection, results, movement, blocks, reconnect, containers/);
  assert.deepEqual(printedSkips(r.stdout), readPolicy().skip.map(e => `SKIP ${e.suite}: ${e.reason}`));
  assert.doesNotMatch(r.stdout + r.stderr, /runner sentinel|TAP version|ENOENT/);
});

test('real CLI dispatches all six selected sentinel files and prints the same policy skips', t => {
  const r = fixture(t).run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /# tests 6/); assert.match(r.stdout, /# pass 6/);
  for (const s of required) assert.match(r.stdout, new RegExp(`${s} runner sentinel`));
  assert.deepEqual(printedSkips(r.stdout), readPolicy().skip.map(e => `SKIP ${e.suite}: ${e.reason}`));
  assert.doesNotMatch(r.stdout, /PLAN ONLY/);
});

test('selected sentinel failure is propagated, never converted to a skip or success', t => {
  const f = fixture(t);
  writeFileSync(join(f.root, 'conformance/blocks.test.mjs'), "throw new Error('deliberate sentinel failure');\n");
  const r = f.run(); assert.equal(r.status, 1); assert.match(r.stdout, /deliberate sentinel failure/);
});

test('subset run is visibly labelled and cannot override a policy skip', t => {
  const f = fixture(t), r = f.run('--suite', 'connection');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /# tests 1/);
  assert.match(r.stdout, /not selected by --suite \(5\): results, movement, blocks, reconnect, containers/);
  assert.match(r.stdout, /SUBSET RUN - does not establish full configured conformance/);
  const refused = f.run('--suite', 'talk');
  assert.equal(refused.status, 2); assert.match(refused.stderr, /skipped by policy/);
  assert.doesNotMatch(refused.stdout, /TAP version/);
});

test('missing required suite fails even in plan-only mode', t => {
  const f = fixture(t); unlinkSync(join(f.root, 'conformance/containers.test.mjs'));
  const r = f.run('--plan'); assert.equal(r.status, 1); assert.match(r.stderr, /required suite containers is missing/);
});

test('invalid or missing policy fails before suite execution', t => {
  const f = fixture(t), p = readPolicy(); p.skip.pop(); f.setPolicy(p);
  let r = f.run(); assert.equal(r.status, 2); assert.match(r.stderr, /unclassified suites/);
  assert.doesNotMatch(r.stdout, /TAP version/);
  unlinkSync(join(f.root, 'conformance/client-skips.json'));
  r = f.run(); assert.equal(r.status, 2); assert.match(r.stderr, /client-skips.json/);
  assert.doesNotMatch(r.stdout, /TAP version/);
});

test('optional suite may be enabled only by explicitly updating the exhaustive policy', () => {
  const p = readPolicy(); p.run.push('sight'); p.skip = p.skip.filter(e => e.suite !== 'sight');
  const checked = validateClientPolicy(p); assert.ok(checked.run.includes('sight'));
  assert.equal(checked.skip.length, optional.length - 1);
});

test('reference config retains all shipped suites and no policy skips', () => {
  const plan = loadSuitePlan(join(driver, 'conformance/config.demo.json'));
  assert.deepEqual(plan.selected, SUITES); assert.deepEqual(plan.skip, []);
  assert.equal(plan.policyPath, null); assert.match(formatSuitePlan(plan), /all shipped suites enabled/);
});
