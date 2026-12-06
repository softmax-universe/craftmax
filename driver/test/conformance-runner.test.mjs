import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const driver = dirname(dirname(fileURLToPath(import.meta.url)));
// Keep this explicit: removing a shipped suite from the runner must fail too.
const suites = ['connection', 'bodies', 'results', 'movement', 'blocks', 'sight', 'talk', 'kill', 'reconnect', 'containers', 'pointing', 'menu', 'villager', 'optional', 'haul', 'build', 'mine', 'limits', 'opening', 'away', 'border', 'golem', 'faults', 'mcp', 'examples'];
function fixture(t, missing) {
  const root = mkdtempSync(join(tmpdir(), 'craftmax-runner-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'conformance'));
  for (const file of ['run.mjs', 'suite-policy.mjs']) copyFileSync(join(driver, 'conformance', file), join(root, 'conformance', file));
  writeFileSync(join(root, 'config.json'), '{}');
  symlinkSync(join(driver, 'src'), join(root, 'src'), 'dir');
  symlinkSync(join(driver, 'kit'), join(root, 'kit'), 'dir');
  for (const suite of suites) if (suite !== missing) {
    writeFileSync(join(root, 'conformance', `${suite}.test.mjs`), 'throw new Error("suite must not execute");\n');
  }
  return (...args) => spawnSync(process.execPath, [join(root, 'conformance/run.mjs'), ...args,
    '--config', join(root, 'config.json')], { encoding: 'utf8', timeout: 10000 });
}
for (const suite of suites) {
  for (const proxy of [false, true]) test(`default runner refuses missing ${suite}, proxy=${proxy}`, t => {
    const run = fixture(t, suite)(...(proxy ? ['--proxy'] : []));
    assert.equal(run.error, undefined);
    assert.equal(run.status, 1);
    assert.match(run.stderr, new RegExp(`required suite ${suite} is missing:`));
    assert.doesNotMatch(run.stderr, /ENOENT|suite must not execute/);
  });
  test(`explicit runner refuses missing ${suite}`, t => {
    const run = fixture(t, suite)('--suite', suite);
    assert.equal(run.status, 1);
    assert.match(run.stderr, new RegExp(`required suite ${suite} is missing:`));
  });
}
test('unknown suite is rejected before config loading or suite execution', t => {
  const run = fixture(t)('--suite', 'not-a-suite', '--proxy');
  assert.equal(run.status, 2);
  assert.match(run.stderr, /unknown suite not-a-suite/);
  assert.doesNotMatch(run.stderr, /ENOENT|suite must not execute/);
});