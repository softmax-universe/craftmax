import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { MAX_BYTES, SOURCE_ID, grade } from './verify.mjs';

const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
// Independent test geometry, not a copy of task.expected or the shape planner.
function fixture() {
  const blocks = [];
  for (let x = 0; x < 3; x++) for (let y = 78; y < 81; y++) for (let z = 0; z < 3; z++) {
    if (x === 1 && y === 79 && z === 1) continue;
    blocks.push({ x, y, z, block: 'minecraft:oak_planks' });
  }
  return { version: 1, taskId: 'build-hut', sourceId: SOURCE_ID,
    sourcePosition: { x: -6, y: 78, z: 0 },
    initial: { source: [{ slot: 0, item: 'minecraft:oak_planks', count: 28 }], blocks: [] },
    observation: { source: [{ slot: 0, item: 'minecraft:oak_planks', count: 2 }], blocks,
      hand: [], blocksExact: true, noDrops: true, status: 'done', placed: 26, skipped: 0,
      actions: 100, modelRequests: 0, wallMs: 1000, outOfClaimAttempts: 0, claimReachRefusals: 0 } };
}
async function context(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hut verifier '));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const output = path.join(root, 'output with spaces');
  await fs.mkdir(output);
  const input = path.join(root, 'observation with spaces.json');
  await fs.writeFile(input, JSON.stringify(fixture()));
  const run = (args = [input, output], script = shell) => spawnSync('sh', [script, ...args],
    { cwd: root, encoding: 'utf8', timeout: 5000 });
  const reward = async () => JSON.parse(await fs.readFile(path.join(output, 'reward.json'), 'utf8'));
  return { root, input, output, run, reward };
}

test('actual shell accepts independent hollow shell, spaces, and boundary budgets', async t => {
  const c = await context(t);
  const v = fixture();
  v.observation.actions = 200; v.observation.wallMs = 60000;
  v.observation.blocks.reverse();
  await fs.writeFile(c.input, JSON.stringify(v));
  assert.equal(c.run().status, 0);
  assert.deepEqual(await c.reward(), { reward: 1,
    subRewards: { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 } });
  // Also exercise shell resolution when the task itself lives under a space path.
  const copy = path.join(c.root, 'checkout with spaces');
  await fs.mkdir(path.join(copy, 'evals', 'jobs'), { recursive: true });
  await fs.cp(new URL('./', import.meta.url), path.join(copy, 'evals/harbor/build-hut'), { recursive: true });
  for (const name of ['build-score.mjs', 'voxel-score.mjs', 'build-tasks.json']) {
    await fs.copyFile(new URL(`../../jobs/${name}`, import.meta.url), path.join(copy, 'evals/jobs', name));
  }
  assert.equal(c.run(undefined, path.join(copy, 'evals/harbor/build-hut/tests/test.sh')).status, 0);
});

const mutations = {
  'filled center': v => v.observation.blocks.push({ x: 1, y: 79, z: 1, block: 'minecraft:oak_planks' }),
  'missing wall': v => v.observation.blocks.splice(v.observation.blocks.findIndex(p => p.x === 0 && p.y === 79 && p.z === 1), 1),
  'missing roof': v => v.observation.blocks.splice(v.observation.blocks.findIndex(p => p.x === 1 && p.y === 80 && p.z === 1), 1),
  'wrong material': v => { v.observation.blocks[0].block = 'minecraft:stone'; },
  'duplicate cell': v => v.observation.blocks.push(v.observation.blocks[0]),
  'lost plank': v => { v.observation.source[0].count = 1; },
  'duplicated plank': v => { v.observation.source[0].count = 3; },
  'retained hand': v => v.observation.hand.push({ item: 'minecraft:oak_planks', count: 1 }),
  'incorrect placement count': v => { v.observation.placed = 25; },
  'skipped block': v => { v.observation.skipped = 1; },
  'incomplete world': v => { v.observation.blocksExact = false; },
  'drops': v => { v.observation.noDrops = false; },
  'claim attempt': v => { v.observation.outOfClaimAttempts = 1; },
  'reach refusal': v => { v.observation.claimReachRefusals = 1; },
  'action budget': v => { v.observation.actions = 201; },
  'wall budget': v => { v.observation.wallMs = 60001; },
  'model budget': v => { v.observation.modelRequests = 1; },
  'failed status': v => { v.observation.status = 'failed'; },
  'wrong task': v => { v.taskId = 'build-wall'; },
  'wrong source': v => { v.sourceId = 'runner'; },
  'wrong chest': v => { v.sourcePosition.x = -5; },
  'wrong initial stock': v => { v.initial.source[0].count = 29; },
  'forged reward': v => { v.reward = 1; v.subRewards = { correct: 1 }; },
  'forged pass': v => { v.observation.passed = true; },
  'nonboolean exactness': v => { v.observation.blocksExact = 'true'; },
  'missing metric': v => { delete v.observation.actions; },
  'negative metric': v => { v.observation.actions = -1; },
  'fractional count': v => { v.observation.placed = 26.5; },
};
for (const [name, mutate] of Object.entries(mutations)) {
  test(`actual shell rejects ${name} after a positive result`, async t => {
    const c = await context(t);
    assert.equal(c.run().status, 0);
    const v = fixture(); mutate(v);
    await fs.writeFile(c.input, JSON.stringify(v));
    const run = c.run();
    assert.equal(run.status, 1, run.stderr);
    const result = await c.reward();
    assert.ok(result.reward < 1 && result.reward >= 0 && result.reward <= 0.85);
    assert.ok(Object.values(result.subRewards).every(x => x === 0 || x === 1));
  });
}

for (const [name, raw] of [ ['malformed', '{'], ['empty', ''], ['oversized', ' '.repeat(MAX_BYTES + 1)],
  ['nonfinite', JSON.stringify(fixture()).replace('"wallMs":1000', '"wallMs":1e999')],
  ['invalid UTF8', Buffer.from([0xff])], ['null', 'null'] ]) {
  test(`actual shell invalidates stale reward for ${name} input`, async t => {
    const c = await context(t);
    assert.equal(c.run().status, 0);
    await fs.writeFile(c.input, raw);
    assert.equal(c.run().status, 1);
    assert.equal((await c.reward()).reward, 0);
  });
}

test('missing input invalidates stale reward; no input modifications', async t => {
  const c = await context(t);
  const before = await fs.readFile(c.input);
  assert.equal(c.run().status, 0);
  assert.deepEqual(await fs.readFile(c.input), before);
  await fs.unlink(c.input);
  assert.equal(c.run().status, 1);
  assert.equal((await c.reward()).reward, 0);
});

test('partial scoring is recomputed, not accepted from runner', async () => {
  const v = fixture(); v.observation.outOfClaimAttempts = 1;
  assert.deepEqual(await grade(v), { reward: 0.75,
    subRewards: { correct: 1, conserved: 1, zeroOutOfClaim: 0, withinBudget: 1 } });
  v.reward = 1;
  await assert.rejects(grade(v));
});

test('symlink files and parents rejected without following or modifying targets', async t => {
  const c = await context(t);
  const target = path.join(c.root, 'outside');
  await fs.writeFile(target, 'untouched');
  await fs.symlink(target, path.join(c.output, 'reward.json'));
  assert.equal(c.run().status, 1);
  assert.equal(await fs.readFile(target, 'utf8'), 'untouched');
  assert.equal((await c.reward()).reward, 0);
  await fs.unlink(c.input); await fs.symlink(target, c.input);
  assert.equal(c.run().status, 1);
  assert.equal((await c.reward()).reward, 0);
  const alias = path.join(c.root, 'alias');
  await fs.symlink(c.output, alias);
  assert.equal(c.run([c.input, alias]).status, 1);
  const parentAlias = path.join(c.root, 'parent alias');
  await fs.symlink(c.root, parentAlias);
  assert.equal(c.run([path.join(parentAlias, path.basename(c.input)), c.output]).status, 1);
  assert.equal(await fs.readFile(target, 'utf8'), 'untouched');
});

test('nonregular input fails promptly; unsafe output and exclusive lock fail closed', async t => {
  const c = await context(t);
  await fs.unlink(c.input); await fs.mkdir(c.input);
  assert.equal(c.run().status, 1);
  assert.equal((await c.reward()).reward, 0);
  await fs.rm(c.input, { recursive: true });
  assert.equal(spawnSync('mkfifo', [c.input]).status, 0);
  assert.equal(c.run().status, 1);
  await fs.unlink(c.input); await fs.writeFile(c.input, JSON.stringify(fixture()));
  await fs.mkdir(path.join(c.output, '.build-hut-verifier.lock'));
  assert.equal(c.run().status, 1);
  assert.equal((await c.reward()).reward, 0);
  await fs.rmdir(path.join(c.output, '.build-hut-verifier.lock'));
  await fs.unlink(path.join(c.output, 'reward.json')); await fs.mkdir(path.join(c.output, 'reward.json'));
  assert.equal(c.run().status, 1);
  assert.ok((await fs.stat(path.join(c.output, 'reward.json'))).isDirectory());
  assert.equal(c.run([c.input, path.join(c.root, 'missing output')]).status, 1);
});
