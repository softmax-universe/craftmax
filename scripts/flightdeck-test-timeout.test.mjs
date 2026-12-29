// Forced hangs: the Flightdeck runner must fail, and name what hung.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('../examples/flightdeck/test/run.sh', import.meta.url));

function run(t, source, env) {
  const dir = mkdtempSync(join(tmpdir(), 'flightdeck-hang-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'hang.test.mjs');
  writeFileSync(file, `import test from 'node:test';\n${source}`);
  // Without NODE_TEST_CONTEXT the inner runner reports on its own, as in CI.
  const { NODE_TEST_CONTEXT, ...inherited } = process.env;
  return { file, ...spawnSync('bash', [runner, file], { encoding: 'utf8', timeout: 20000, env: { ...inherited, ...env } }) };
}

test('no workflow runs Flightdeck tests around the runner', () => {
  const workflows = new URL('../.github/workflows/', import.meta.url);
  const direct = readdirSync(workflows).flatMap(name => readFileSync(new URL(name, workflows), 'utf8').split('\n')
    .filter(line => /node\b.*--test\b.*examples\/flightdeck\/test/.test(line)).map(line => `${name}: ${line.trim()}`));
  assert.deepEqual(direct, []);
});

test('a hung test fails by name and the tests after it still run', t => {
  const result = run(t, `
    test('quick', () => {});
    test('forced hang', () => new Promise(() => { setTimeout(() => {}, 2000); }));
    test('after the hang', () => {});
  `, { FLIGHTDECK_TEST_TIMEOUT_MS: '500', FLIGHTDECK_FILE_TIMEOUT_S: '10' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /not ok \d+ - forced hang|✖ forced hang/);
  assert.match(result.stdout, /test timed out after 500ms/);
  assert.match(result.stdout, /after the hang/);
});

test('a handle left open by a hung test cannot keep the run alive', t => {
  const result = run(t, `
    test('forced hang', () => new Promise(() => { setInterval(() => {}, 1000); }));
  `, { FLIGHTDECK_TEST_TIMEOUT_MS: '500', FLIGHTDECK_FILE_TIMEOUT_S: '3' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /not ok \d+ - forced hang|✖ forced hang/);
  assert.ok(result.stderr.includes(`FAILED: ${result.file} (exit `), result.stderr);
  assert.match(result.stderr, /\(exit (124|137|142);/);
});

test('a busy loop is ended by the file limit, naming the file', t => {
  const result = run(t, `test('spins', () => { for (;;); });`, { FLIGHTDECK_FILE_TIMEOUT_S: '2' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stderr.includes(`FAILED: ${result.file} (exit `), result.stderr);
  assert.match(result.stderr, /\(exit (124|137|142);/);
});
