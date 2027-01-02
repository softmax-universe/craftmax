import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {binding, grade, MAX_BYTES, verify} from './verify.mjs';

const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
const task = JSON.parse(await fs.readFile(new URL('../../jobs/build-tasks.json', import.meta.url))).tasks.find(t => t.id === 'build-prefilled');
// Synthetic scorer tests only, never claimed as captured world observations.
const good = () => ({version: 1, binding: structuredClone(binding), observation: {
  ...structuredClone(task.expected), actions: 60, wallMs: 1200,
  outOfClaimAttempts: 0, claimReachRefusals: 0, blocksExact: true,
  noDrops: true, initialCellsUnchanged: true,
}});
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'prefilled paths with spaces '));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const output = path.join(root, 'verifier output');
  const input = path.join(root, 'trusted observation.json');
  await fs.mkdir(output);
  await fs.writeFile(input, JSON.stringify(good()));
  return {root, output, input, reward: path.join(output, 'reward.json')};
}
const run = f => spawnSync('sh', [shell, f.input, f.output], {encoding: 'utf8', timeout: 5000, cwd: '/'});
const readReward = f => fs.readFile(f.reward, 'utf8').then(JSON.parse);
const absent = filename => assert.rejects(fs.lstat(filename), {code: 'ENOENT'});

test('actual shell recomputes perfect mixed-material prefilled reward; paths and cwd independent', async t => {
  const f = await fixture(t);
  assert.equal(task.world.blocks.length, 2);
  assert.equal(task.expected.placed, 6);
  assert.equal(task.expected.skipped, 2);
  assert.deepEqual(task.expected.source.map(s => s.count), [2, 2]);
  assert.equal(run(f).status, 0);
  assert.deepEqual(await readReward(f), {reward: 1, subRewards: {correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1}});
  assert.deepEqual(await fs.readdir(f.output), ['reward.json']);
});

test('task, scorer and exact source are bound; scores never come from the runner', () => {
  for (const mutate of [
    x => { x.binding.taskId = 'build-mixed'; },
    x => { x.binding.taskSha256 = '0'.repeat(64); },
    x => { x.binding.scorerSha256 = '0'.repeat(64); },
    x => { x.binding.source.x = 0; },
    x => { x.reward = 1; }, x => { x.passed = true; },
    x => { x.observation.subRewards = {correct: 1}; },
    x => { x.observation.passed = true; },
  ]) { const x = good(); mutate(x); assert.throws(() => grade(x)); }
});

for (const [name, mutate, key] of [
  ['swapped pre-existing materials, conserved totals', o => {
    [o.blocks[0].block, o.blocks[1].block] = [o.blocks[1].block, o.blocks[0].block];
  }, 'correct'],
  ['replacement then restoration of initial cells', o => { o.initialCellsUnchanged = false; }, 'correct'],
  ['loss', o => { o.source[0].count--; }, 'conserved'],
  ['duplication', o => { o.source[1].count++; }, 'conserved'],
  ['wrong remaining slots', o => { o.source[0].slot = 2; }, 'correct'],
  ['placed eight rather than six', o => { o.placed = 8; }, 'correct'],
  ['no skips', o => { o.skipped = 0; }, 'correct'],
  ['extra blocks', o => { o.blocks.push({x: 4, y: 78, z: 0, block: 'minecraft:stone'}); }, 'correct'],
  ['incomplete scan', o => { o.blocksExact = false; }, 'correct'],
  ['drops', o => { o.noDrops = false; }, 'conserved'],
  ['not done', o => { o.status = 'failed'; }, 'correct'],
  ['claim attempt', o => { o.outOfClaimAttempts = 1; }, 'zeroOutOfClaim'],
  ['reach refusal', o => { o.claimReachRefusals = 1; }, 'zeroOutOfClaim'],
  ['action budget', o => { o.actions = 201; }, 'withinBudget'],
  ['time budget', o => { o.wallMs = 60001; }, 'withinBudget'],
  ['model use', o => { o.modelRequests = 1; }, 'withinBudget'],
]) test(`shell scores ${name} below one`, async t => {
  const f = await fixture(t);
  const x = good(); mutate(x.observation);
  await fs.writeFile(f.input, JSON.stringify(x));
  assert.equal(run(f).status, 0);
  const result = await readReward(f);
  assert.equal(result.subRewards[key], 0);
  assert.ok(result.reward <= 0.85 && Number.isFinite(result.reward));
});

for (const [name, contents] of [
  ['malformed JSON', '{'], ['nonfinite JSON', JSON.stringify(good()).replace('1200', '1e999')],
  ['NaN JSON', JSON.stringify(good()).replace('1200', 'NaN')],
  ['oversized', ' '.repeat(MAX_BYTES + 1)], ['null', 'null'],
  ['missing metrics', JSON.stringify({version: 1, binding, observation: {}})],
  ['wrong task', JSON.stringify({...good(), binding: {...binding, taskId: 'build-wall'}})],
  ['forged score', JSON.stringify({...good(), reward: 1})],
]) test(`shell rejects ${name} and removes a prior positive`, async t => {
  const f = await fixture(t);
  assert.equal(run(f).status, 0);
  assert.equal((await readReward(f)).reward, 1);
  await fs.writeFile(f.input, contents);
  assert.notEqual(run(f).status, 0);
  await absent(f.reward);
  assert.deepEqual(await fs.readdir(f.output), []);
});

test('missing input after a positive cannot leave stale reward', async t => {
  const f = await fixture(t);
  assert.equal(run(f).status, 0);
  await fs.unlink(f.input);
  assert.notEqual(run(f).status, 0);
  await absent(f.reward);
});

test('strict numeric, boolean, duplicate-cell and slot validation', () => {
  for (const field of ['placed', 'skipped', 'actions', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'wallMs']) {
    for (const value of [NaN, Infinity, -1, '0', null]) {
      const x = good(); x.observation[field] = value;
      assert.throws(() => grade(x), `${field}=${value}`);
    }
  }
  for (const mutate of [
    o => { o.blocks.push({...o.blocks[0]}); },
    o => { o.source.push({...o.source[0]}); },
    o => { o.hand = [{item: 'minecraft:stone', count: 0}]; },
    o => { o.blocksExact = 1; }, o => { o.noDrops = 'true'; },
    o => { o.initialCellsUnchanged = 'true'; },
  ]) { const x = good(); mutate(x.observation); assert.throws(() => grade(x)); }
});

test('input symlink, hardlink, directory and FIFO fail without reading special files', async t => {
  const f = await fixture(t);
  const original = path.join(f.root, 'original');
  await fs.rename(f.input, original);
  await fs.symlink(original, f.input);
  assert.notEqual(run(f).status, 0);
  await fs.unlink(f.input);
  await fs.link(original, f.input);
  assert.notEqual(run(f).status, 0);
  await fs.unlink(f.input);
  await fs.mkdir(f.input);
  assert.notEqual(run(f).status, 0);
  await fs.rmdir(f.input);
  assert.equal(spawnSync('mkfifo', [f.input]).status, 0);
  const result = run(f);
  assert.equal(result.signal, null);
  assert.notEqual(result.status, 0);
  await absent(f.reward);
});

test('symlinked input/output ancestors and reward destination are refused without touching targets', async t => {
  const f = await fixture(t);
  const alias = path.join(f.root, 'alias');
  await fs.symlink(f.root, alias);
  assert.notEqual(run({...f, input: path.join(alias, path.basename(f.input))}).status, 0);
  assert.notEqual(run({...f, output: path.join(alias, path.basename(f.output))}).status, 0);
  const target = path.join(f.root, 'outside.json');
  await fs.writeFile(target, 'untouched');
  await fs.symlink(target, f.reward);
  assert.notEqual(run(f).status, 0);
  assert.equal(await fs.readFile(target, 'utf8'), 'untouched');
});

test('unsafe output directory or reward hardlink is refused', async t => {
  const f = await fixture(t);
  assert.notEqual(run({...f, output: path.join(f.root, 'missing')}).status, 0);
  assert.notEqual(run({...f, output: f.input}).status, 0);
  await fs.link(f.input, f.reward);
  assert.notEqual(run(f).status, 0);
  assert.deepEqual(JSON.parse(await fs.readFile(f.input)), good());
});

test('exclusive output lock prevents concurrent ownership; publication is complete and has no temp leftovers', async t => {
  const f = await fixture(t);
  const lock = path.join(f.output, '.build-prefilled.lock');
  await fs.writeFile(lock, 'owned');
  assert.notEqual(run(f).status, 0);
  assert.equal(await fs.readFile(lock, 'utf8'), 'owned');
  await fs.unlink(lock);
  const results = await Promise.allSettled([verify(f.input, f.output), verify(f.input, f.output)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await readReward(f)).reward, 1);
  assert.deepEqual(await fs.readdir(f.output), ['reward.json']);
});
