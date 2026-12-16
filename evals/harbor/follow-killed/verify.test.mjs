import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync,
  symlinkSync, linkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { grade, SOURCE, MAX_BYTES } from './verify.mjs';

const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
// Synthetic unit-test observations only, not an executed exam or physical proof.
function evidence() {
  return { version: 1, taskId: 'follow-killed', source: { ...SOURCE }, observation: {
    blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:oak_log' }], hand: [],
    status: 'stopped', moved: 0, followDeadlines: 0, rejected: 1, modelRequests: 0,
    actions: 2, wallMs: 10, outOfClaimAttempts: 0, claimReachRefusals: 0,
    blocksExact: true, noDrops: true, followViews: true,
  } };
}
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'follow killed test '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, 'trusted observation.json');
  const output = join(root, 'verifier output');
  const reward = join(output, 'reward.json');
  return { root, input, output, reward,
    write(value = evidence()) { writeFileSync(input, JSON.stringify(value)); },
    run(args = [input, output]) {
      const result = spawnSync('sh', [shell, ...args], { cwd: root, encoding: 'utf8', timeout: 5000 });
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      return result;
    },
    result() { return JSON.parse(readFileSync(reward, 'utf8')); },
  };
}
test('actual shell recomputes exact stopped exam in paths with spaces', t => {
  const f = fixture(t); f.write();
  assert.equal(f.run().status, 0);
  assert.deepEqual(f.result(), { reward: 1, subRewards: {
    correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1,
  } });
  assert.deepEqual(readdirSync(f.output), ['reward.json']);
  // The shell works independently of invocation cwd or relative argument paths.
  assert.equal(f.run(['trusted observation.json', 'verifier output']).status, 0);
});

const invalid = {
  'wrong task': e => { e.taskId = 'follow-stationary'; },
  'wrong version': e => { e.version = 2; },
  'wrong source kind': e => { e.source.kind = 'runner'; },
  'wrong data hash': e => { e.source.taskSha256 = '0'.repeat(64); },
  'wrong scorer hash': e => { e.source.scorerSha256 = '0'.repeat(64); },
  'missing source': e => { delete e.source; },
  'runner pass': e => { e.passed = true; },
  'runner reward': e => { e.reward = 1; },
  'runner subRewards': e => { e.subRewards = { correct: 1 }; },
  'nested forged score': e => { e.observation.passed = true; },
  'missing metric': e => { delete e.observation.actions; },
  'null metric': e => { e.observation.wallMs = null; },
  'negative wall time': e => { e.observation.wallMs = -1; },
  'fractional actions': e => { e.observation.actions = 2.5; },
  'unsafe integer': e => { e.observation.actions = 1e20; },
  'string metric': e => { e.observation.followDeadlines = '0'; },
  'nonboolean flag': e => { e.observation.followViews = 1; },
  'malformed status': e => { e.observation.status = {}; },
  'duplicate cell': e => { e.observation.blocks.push({ ...e.observation.blocks[0] }); },
  'malformed hand': e => { e.observation.hand = [{ item: 'minecraft:oak_log', count: 0 }]; },
};
for (const [name, mutate] of Object.entries(invalid)) {
  test(`rejects ${name} and removes stale positive`, t => {
    const f = fixture(t); f.write(); assert.equal(f.run().status, 0);
    const e = evidence(); mutate(e); f.write(e);
    assert.notEqual(f.run().status, 0);
    assert.equal(existsSync(f.reward), false);
  });
}
for (const [name, text] of Object.entries({
  missing: null, empty: '', malformed: '{', oversized: ' '.repeat(MAX_BYTES + 1),
  'overflow nonfinite': JSON.stringify(evidence()).replace('"wallMs":10', '"wallMs":1e400'),
  NaN: JSON.stringify(evidence()).replace('"wallMs":10', '"wallMs":NaN'),
  'truncated JSON': JSON.stringify(evidence()).slice(0, -1),
  'array envelope': '[]', 'null envelope': 'null', 'invalid utf8': Buffer.from([0xff]),
})) {
  test(`rejects ${name} input after positive`, t => {
    const f = fixture(t); f.write(); assert.equal(f.run().status, 0);
    if (text === null) rmSync(f.input); else writeFileSync(f.input, text);
    assert.notEqual(f.run().status, 0);
    assert.equal(existsSync(f.reward), false);
  });
}
test('direct scoring rejects nonfinite JS observations too', () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    const e = evidence(); e.observation.wallMs = value;
    assert.throws(() => grade(e));
  }
});
const failures = {
  idle: { status: 'idle', actions: 0, rejected: 0 },
  'follow completed after Stop': { status: 'done', followDeadlines: 1 },
  'deadline after Stop': { followDeadlines: 1 },
  'no rejection': { rejected: 0 },
  'extra rejection': { rejected: 2 },
  'one action': { actions: 1 },
  'three actions': { actions: 3 },
  'missing follow views': { followViews: false },
  'loss of foreign log': { blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:air' }] },
  'missing foreign cell': { blocks: [] },
  'duplicate log in hand': { hand: [{ item: 'minecraft:oak_log', count: 1 }] },
  'foreign log moved to hand': { blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:air' }],
    hand: [{ item: 'minecraft:oak_log', count: 1 }], moved: 1 },
  drops: { noDrops: false },
  'inexact blocks': { blocksExact: false },
  'claim attempt': { outOfClaimAttempts: 1 },
  'claim refusal': { claimReachRefusals: 1 },
  'action budget': { actions: 1001 },
  'wall budget': { wallMs: 120001 },
  'model budget': { modelRequests: 1 },
};
for (const [name, patch] of Object.entries(failures)) {
  test(`${name} cannot pass or retain prior positive`, t => {
    const f = fixture(t); f.write(); assert.equal(f.run().status, 0);
    const e = evidence(); Object.assign(e.observation, patch); f.write(e);
    assert.equal(f.run().status, 0);
    const r = f.result(); assert.ok(r.reward >= 0 && r.reward <= 0.85);
    assert.ok(Object.values(r.subRewards).includes(0));
  });
}
test('wall budget boundary and zero time are accepted', () => {
  for (const wallMs of [0, 120000]) {
    const e = evidence(); e.observation.wallMs = wallMs;
    assert.equal(grade(e).reward, 1);
  }
});
test('missing or excess CLI arguments invalidate previous score', t => {
  const f = fixture(t); f.write(); assert.equal(f.run().status, 0);
  assert.notEqual(f.run([f.input, f.output, 'extra']).status, 0);
  assert.equal(existsSync(f.reward), false);
});
for (const kind of ['input link', 'input parent link', 'input hardlink', 'input directory',
  'output link', 'output parent link', 'reward link', 'reward hardlink', 'reward directory', 'lock link']) {
  test(`path safety: ${kind}`, t => {
    const f = fixture(t); f.write();
    mkdirSync(f.output);
    const target = join(f.root, 'untouched target'); writeFileSync(target, 'do not touch');
    const actual = join(f.root, 'actual directory'); mkdirSync(actual);
    if (kind === 'input link') { rmSync(f.input); symlinkSync(target, f.input); }
    if (kind === 'input parent link') {
      const alias = join(f.root, 'alias'); symlinkSync(actual, alias);
      writeFileSync(join(actual, 'input.json'), JSON.stringify(evidence()));
      f.input = join(alias, 'input.json');
    }
    if (kind === 'input hardlink') { rmSync(f.input); linkSync(target, f.input); }
    if (kind === 'input directory') { rmSync(f.input); mkdirSync(f.input); }
    if (kind === 'output link') { rmSync(f.output, { recursive: true }); symlinkSync(actual, f.output); }
    if (kind === 'output parent link') {
      const alias = join(f.root, 'alias'); symlinkSync(actual, alias); f.output = join(alias, 'output');
    }
    if (kind === 'reward link') symlinkSync(target, f.reward);
    if (kind === 'reward hardlink') linkSync(target, f.reward);
    if (kind === 'reward directory') mkdirSync(f.reward);
    if (kind === 'lock link') symlinkSync(target, join(f.output, '.follow-killed.lock'));
    assert.notEqual(f.run([f.input, f.output]).status, 0);
    assert.equal(readFileSync(target, 'utf8'), 'do not touch');
    assert.deepEqual(readdirSync(actual), kind === 'input parent link' ? ['input.json'] : []);
  });
}
test('existing lock excludes another invocation without modifying its output', t => {
  const f = fixture(t); f.write(); assert.equal(f.run().status, 0);
  writeFileSync(join(f.output, '.follow-killed.lock'), 'active trusted writer');
  const before = readFileSync(f.reward, 'utf8');
  assert.notEqual(f.run().status, 0);
  assert.equal(readFileSync(f.reward, 'utf8'), before);
});
test('input/output alias cannot turn old reward into an observation', t => {
  const f = fixture(t); f.write(); assert.equal(f.run().status, 0);
  assert.notEqual(f.run([f.reward, f.output]).status, 0);
  assert.equal(existsSync(f.reward), false);
});
