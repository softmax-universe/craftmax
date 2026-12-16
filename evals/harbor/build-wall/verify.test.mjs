import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync,
  symlinkSync, linkSync, rmSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {verify, MAX_BYTES} from './verify.mjs';
const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
// Synthetic test data, not a physical observation or a producer template.
function sample() {
  return {version: 1, taskId: 'build-wall', observed: {
    source: [{slot: 0, item: 'minecraft:oak_planks', count: 2}],
    blocks: [
      {x: 0, y: 78, z: 0, block: 'minecraft:oak_planks'},
      {x: 0, y: 79, z: 0, block: 'minecraft:oak_planks'},
      {x: 1, y: 78, z: 0, block: 'minecraft:oak_planks'},
      {x: 1, y: 79, z: 0, block: 'minecraft:oak_planks'}
    ], hand: [], status: 'done', placed: 4, skipped: 0, modelRequests: 0,
    actions: 200, wallMs: 60000, outOfClaimAttempts: 0, claimReachRefusals: 0,
    blocksExact: true, noDrops: true
  }};
}
const score = input => verify(JSON.stringify(input));
test('canonical exact wall and reordered cells pass at budget boundary', () => {
  assert.deepEqual(score(sample()), {reward: 1, subRewards: {
    correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1}});
  const input = sample(); input.observed.blocks.reverse();
  assert.equal(score(input).reward, 1);
});
const failures = {
  missing: o => o.blocks.pop(),
  extra: o => o.blocks.push({x: 2, y: 78, z: 0, block: 'minecraft:oak_planks'}),
  material: o => {o.blocks[0].block = 'minecraft:stone';},
  floor: o => {o.blocks[1].y = 78; o.blocks[1].z = 1;},
  stockLoss: o => {o.source[0].count = 1;},
  stockGain: o => {o.source[0].count = 3;},
  hand: o => {o.hand = [{item: 'minecraft:oak_planks', count: 1}];},
  fakeSuccess: o => {o.status = 'done'; o.blocks = [];},
  actions: o => {o.actions++;}, wallMs: o => {o.wallMs += .1;},
  modelRequests: o => {o.modelRequests++;}, placed: o => {o.placed--;},
  skipped: o => {o.skipped++;}, outOfClaim: o => {o.outOfClaimAttempts++;},
  reach: o => {o.claimReachRefusals++;}, truncated: o => {o.blocksExact = false;},
  drops: o => {o.noDrops = false;}, cancelled: o => {o.status = 'cancelled';}
};
for (const [name, mutate] of Object.entries(failures)) test(name + ' fails closed', () => {
  const input = sample(); mutate(input.observed); assert.equal(score(input).reward, 0);
});
test('complete evidence, identity and strict envelope required', () => {
  for (const key of Object.keys(sample().observed)) {
    const input = sample(); delete input.observed[key]; assert.throws(() => score(input), key);
  }
  for (const mutate of [
    i => {i.taskId = 'build-floor';}, i => {delete i.taskId;}, i => {i.version = 2;},
    i => {i.reward = 1;}, i => {i.observed.passed = true;},
    i => {i.observed.provenance = {trusted: true};},
    i => {i.observed.blocks.push(i.observed.blocks[0]);},
    i => {i.observed.source.push(i.observed.source[0]);},
    i => {i.observed.actions = -1;}, i => {i.observed.actions = .5;},
    i => {i.observed.wallMs = null;}, i => {i.observed.blocksExact = 'true';},
    i => {i.observed.blocks = Array(101).fill(i.observed.blocks[0]);}
  ]) {const input = sample(); mutate(input); assert.throws(() => score(input));}
});
test('malformed, nonfinite, oversized and truncated text refused', () => {
  const text = JSON.stringify(sample());
  for (const bad of ['', '{', text.slice(0, -1), text + 'x', ' '.repeat(MAX_BYTES + 1),
    text.replace('60000', '1e999'), text.replace('60000', 'NaN'),
    text.replace('60000', 'Infinity')]) assert.throws(() => verify(bad));
});
function isolated(t) {
  const dir = mkdtempSync(join(tmpdir(), 'build wall '));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const output = join(dir, 'verifier output'); mkdirSync(output);
  const input = join(dir, 'observed input.json'); writeFileSync(input, JSON.stringify(sample()));
  const reward = join(output, 'reward.json');
  const run = (...args) => spawnSync('bash', [shell, ...args], {cwd: dir, encoding: 'utf8', timeout: 5000});
  return {dir, output, input, reward, run};
}
test('real shell in isolated cwd with spaces; failed-after-positive cleanup', t => {
  const {output, input, reward, run} = isolated(t);
  assert.equal(run(input, output).status, 0);
  assert.equal(JSON.parse(readFileSync(reward)).reward, 1);
  for (const bad of ['{', JSON.stringify({...sample(), taskId: 'build-floor'}),
    ' '.repeat(MAX_BYTES + 1)]) {
    writeFileSync(input, JSON.stringify(sample())); assert.equal(run(input, output).status, 0);
    writeFileSync(input, bad); assert.equal(run(input, output).status, 1);
    assert.equal(existsSync(reward), false);
    assert.deepEqual(readdirSync(output), []);
  }
  writeFileSync(input, JSON.stringify(sample())); assert.equal(run(input, output).status, 0);
  assert.equal(run(input, output, 'extra').status, 1); assert.equal(existsSync(reward), false);
  assert.equal(run(input, output).status, 0);
  const failed = sample(); failed.observed.blocks.pop(); writeFileSync(input, JSON.stringify(failed));
  assert.equal(run(input, output).status, 1); assert.equal(JSON.parse(readFileSync(reward)).reward, 0);
});
test('missing input and nonregular input fail without stale reward', t => {
  const {dir, output, input, reward, run} = isolated(t);
  for (const path of [join(dir, 'missing'), dir]) {
    assert.equal(run(input, output).status, 0); assert.equal(run(path, output).status, 1);
    assert.equal(existsSync(reward), false);
  }
});
test('symlink inputs/ancestors refused; stale reward removed first', t => {
  const {dir, output, input, reward, run} = isolated(t);
  const alias = join(dir, 'input link'); symlinkSync(input, alias);
  const parent = join(dir, 'parent link'); symlinkSync(dir, parent);
  for (const path of [alias, join(parent, 'observed input.json')]) {
    assert.equal(run(input, output).status, 0); assert.equal(run(path, output).status, 1);
    assert.equal(existsSync(reward), false);
  }
});
test('output symlinks and reward symlinks cannot alter target', t => {
  const {dir, output, input, reward, run} = isolated(t);
  const sentinel = join(dir, 'sentinel'); writeFileSync(sentinel, 'unchanged');
  symlinkSync(sentinel, reward);
  assert.equal(run(input, output).status, 1); assert.equal(existsSync(reward), false);
  assert.equal(readFileSync(sentinel, 'utf8'), 'unchanged');
  linkSync(sentinel, reward); assert.equal(run(input, output).status, 0);
  assert.equal(readFileSync(sentinel, 'utf8'), 'unchanged');
  const alias = join(dir, 'output link'); symlinkSync(output, alias);
  assert.equal(run(input, alias).status, 1);
  assert.equal(run(input, join(alias, '..', 'output link')).status, 1);
  assert.equal(run(input, input).status, 1);
  assert.equal(run(input, join(dir, 'absent')).status, 1);
});
test('supplied path traversal cannot normalize away invalid components', t => {
  const {dir, output, input, reward, run} = isolated(t);
  const alias = join(dir, 'link'); symlinkSync(output, alias);
  // Deliberately do not use path.join: it would erase the tested traversal.
  for (const path of [`${output}/missing/..`, `${input}/..`, `${alias}/..`]) {
    assert.equal(run(input, path).status, 1);
    assert.equal(existsSync(join(dir, 'reward.json')), false);
    assert.equal(existsSync(reward), false);
  }
  for (const path of [`${dir}/missing/../observed input.json`, `${alias}/../observed input.json`]) {
    assert.equal(run(input, output).status, 0);
    assert.equal(run(path, output).status, 1); assert.equal(existsSync(reward), false);
  }
  assert.equal(run(input, `${output}/.`).status, 0);
});
test('input/output collision invalidates prior positive rather than reading reward', t => {
  const {output, input, reward, run} = isolated(t);
  assert.equal(run(input, output).status, 0); assert.equal(run(reward, output).status, 1);
  assert.equal(existsSync(reward), false);
});
