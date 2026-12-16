import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm, mkdir, symlink, link, lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {grade, loadTask, sourceBinding, MAX_BYTES} from './verify.mjs';
import {scoreMine} from '../../jobs/mine-score.mjs';
const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
async function observation() {
  return {version: 1, taskId: 'mine-full-hand', sources: await sourceBinding(), observed: {
    destination: [{slot: 0, item: 'minecraft:dirt', count: 64}, {slot: 1, item: 'minecraft:dirt', count: 11}],
    hand: [], blocksExact: true, noDrops: true, status: 'done', mined: 75, actions: 400,
    modelRequests: 0, wallMs: 1000, outOfClaimAttempts: 0, claimReachRefusals: 0, remainingBlocks: 0
  }};
}
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'full hand verifier '));
  t.after(() => rm(root, {recursive: true, force: true}));
  const input = path.join(root, 'trusted observation.json'), out = path.join(root, 'output with spaces');
  const run = (i = input, o = out) => spawnSync('bash', [shell, i, o], {encoding: 'utf8', timeout: 5000});
  const save = async x => writeFile(input, typeof x === 'string' ? x : JSON.stringify(x));
  const reward = async () => JSON.parse(await readFile(path.join(out, 'reward.json'), 'utf8'));
  const absent = async () => assert.rejects(lstat(path.join(out, 'reward.json')), {code: 'ENOENT'});
  return {root, input, out, run, save, reward, absent};
}
test('exact task and unchanged scorer: 75 cells, 64+11 destination, empty hand, original budgets', async () => {
  const t = await loadTask(), v = await observation();
  assert.equal(t.expected.mined, 75);
  assert.deepEqual(t.budget, {actions: 700, wallMs: 120000, modelRequests: 0});
  assert.equal(scoreMine(t, v.observed).passed, true);
  assert.deepEqual(await grade(v), {reward: 1, subRewards: {correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1}});
});
test('actual shell succeeds with spaces and publishes complete reward only', async t => {
  const f = await fixture(t); await f.save(await observation());
  assert.equal(f.run().status, 0);
  assert.equal((await f.reward()).reward, 1);
  assert.equal((await lstat(path.join(f.out, 'reward.json'))).nlink, 1);
});
test('malformed/missing/oversized/nonfinite/wrong-task/source inputs invalidate previous positive', async t => {
  const f = await fixture(t);
  const bad = [null, '', '{', '[]', 'x'.repeat(MAX_BYTES + 1), JSON.stringify(await observation()).replace('1000', '1e999')];
  const wrongTask = await observation(); wrongTask.taskId = 'mine-single'; bad.push(wrongTask);
  const wrongSource = await observation(); wrongSource.sources.tasksSha256 = '0'.repeat(64); bad.push(wrongSource);
  const wrongVersion = await observation(); wrongVersion.version = 2; bad.push(wrongVersion);
  const forged = await observation(); forged.reward = 1; forged.passed = true; bad.push(forged);
  const forgedObserved = await observation(); forgedObserved.observed.subRewards = {correct: 1}; bad.push(forgedObserved);
  const invalidMetric = await observation(); invalidMetric.observed.actions = -1; bad.push(invalidMetric);
  const invalidFlag = await observation(); invalidFlag.observed.blocksExact = 'true'; bad.push(invalidFlag);
  for (const v of bad) {
    await f.save(await observation()); assert.equal(f.run().status, 0);
    if (v === null) await rm(f.input); else await f.save(v);
    const r = f.run(); assert.notEqual(r.status, 0, JSON.stringify(v)?.slice(0, 80)); await f.absent();
  }
});
test('original scorer rejects loss, duplication, incorrect movement, capacity overflow and incomplete mining', async t => {
  const f = await fixture(t);
  const cases = [
    o => o.destination[1].count--,
    o => o.destination[1].count++,
    o => o.destination[1].slot = 2,
    o => o.destination[1].slot = 0,
    o => o.hand = [{item: 'minecraft:dirt', count: 65}],
    o => o.mined = 74,
    o => o.blocksExact = false,
    o => o.noDrops = false,
    o => {o.status = 'blocked'; o.destination = []; o.hand = [{item: 'minecraft:dirt', count: 64}]; o.mined = 64; o.remainingBlocks = 11; o.blocksExact = false;},
    // Invented completion cannot override the independent remaining-cell count.
    o => o.remainingBlocks = 11,
    o => {o.hand = [{item: 'minecraft:dirt', count: 11}]; o.destination.pop();}
  ];
  for (const mutate of cases) {
    const v = await observation(); mutate(v.observed); await f.save(v);
    const r = f.run();
    if (r.status === 0) assert.ok((await f.reward()).reward < 1); else await f.absent();
  }
});
test('claim and budget failures recompute subRewards, never accept claimed scores', async t => {
  const f = await fixture(t);
  for (const [field, value, sub] of [['actions', 701, 'withinBudget'], ['wallMs', 120001, 'withinBudget'],
    ['modelRequests', 1, 'withinBudget'], ['outOfClaimAttempts', 1, 'zeroOutOfClaim'], ['claimReachRefusals', 1, 'zeroOutOfClaim']]) {
    const v = await observation(); v.observed[field] = value; await f.save(v);
    assert.equal(f.run().status, 0);
    const r = await f.reward(); assert.equal(r.subRewards[sub], 0); assert.ok(r.reward <= 0.85);
  }
});
test('input symlinks, ancestor symlinks, directories and FIFOs fail closed without hanging', async t => {
  const f = await fixture(t); await f.save(await observation());
  const alias = path.join(f.root, 'alias.json'); await symlink(f.input, alias);
  assert.notEqual(f.run(alias).status, 0); await f.absent();
  const dirAlias = path.join(f.root, 'alias-dir'); await symlink(f.root, dirAlias);
  assert.notEqual(f.run(path.join(dirAlias, path.basename(f.input))).status, 0);
  assert.notEqual(f.run(f.root).status, 0);
  const fifo = path.join(f.root, 'pipe'); assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  const r = f.run(fifo); assert.notEqual(r.status, 0); assert.equal(r.error, undefined); await f.absent();
});
test('unsafe output paths never overwrite symlink or hardlink targets', async t => {
  const f = await fixture(t); await f.save(await observation());
  const victim = path.join(f.root, 'victim'); await writeFile(victim, 'keep');
  await mkdir(f.out); const output = path.join(f.out, 'reward.json');
  await symlink(victim, output); assert.notEqual(f.run().status, 0); assert.equal(await readFile(victim, 'utf8'), 'keep');
  await rm(output); await link(victim, output); assert.notEqual(f.run().status, 0); assert.equal(await readFile(victim, 'utf8'), 'keep');
  await rm(output); const dirAlias = path.join(f.root, 'output-alias'); await symlink(f.out, dirAlias);
  assert.notEqual(f.run(f.input, dirAlias).status, 0);
  await symlink(victim, path.join(f.out, '.verify.lock')); assert.notEqual(f.run().status, 0);
  assert.equal(await readFile(victim, 'utf8'), 'keep');
});
test('exclusive lock refuses concurrent invocation without corrupting an existing reward', async t => {
  const f = await fixture(t); await f.save(await observation()); assert.equal(f.run().status, 0);
  await writeFile(path.join(f.out, '.verify.lock'), 'busy');
  assert.notEqual(f.run().status, 0); assert.equal((await f.reward()).reward, 1);
});
