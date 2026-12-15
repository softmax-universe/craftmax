import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { verifyCollectOne, atomicJSON } from './verifier.mjs';

const corpus = JSON.parse(await readFile(new URL('../../jobs/small-saved-tasks.json', import.meta.url), 'utf8'));
const task = corpus.tasks.find(t => t.id === 'collect-one');
function correct() {
  const { blocks, hand, ...metrics } = structuredClone(task.expected);
  return { blocks, hand, ...metrics, blocksExact: true, noDrops: true,
    followViews: true, wallMs: 10, outOfClaimAttempts: 0, claimReachRefusals: 0 };
}
async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'harbor-collect-one-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const missing = path => assert.rejects(readFile(path), { code: 'ENOENT' });

test('real scorer: exact saved collect-one and independent observations earn 1', async t => {
  const outputDir = await directory(t);
  const reward = await verifyCollectOne({ outputDir, run: async actual => {
    assert.deepEqual(actual, task); return correct();
  } });
  assert.deepEqual(reward, { reward: 1, subRewards: {
    correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 } });
  assert.deepEqual(await json(join(outputDir, 'reward.json')), reward);
  const evidence = await json(join(outputDir, 'observation.json'));
  assert.equal(evidence.taskId, 'collect-one');
  assert.equal(evidence.score.passed, true);
  assert.deepEqual(evidence.observation, correct());
});

for (const [name, mutate, failed] of [
  ['unchanged world', o => { o.blocks = structuredClone(task.world.blocks); }, ['correct', 'conserved']],
  ['missing hand item', o => { o.hand = []; }, ['correct', 'conserved']],
  ['extra item', o => { o.hand[0].count = 2; }, ['correct', 'conserved']],
  ['outside log removed', o => { o.blocks[1].block = 'minecraft:air'; }, ['correct', 'conserved']],
  ['full world diff', o => { o.blocksExact = false; }, ['correct', 'conserved']],
  ['dropped item', o => { o.noDrops = false; }, ['correct', 'conserved']],
  ['follow views failed', o => { o.followViews = false; }, ['correct']],
  ['claim violation', o => { o.outOfClaimAttempts = 1; }, ['zeroOutOfClaim']],
  ['reach refusal', o => { o.claimReachRefusals = 1; }, ['zeroOutOfClaim']],
  ['wall budget', o => { o.wallMs = task.budget.wallMs + 1; }, ['withinBudget']],
  ['wrong receipt count', o => { o.actions++; }, ['correct']],
]) test(`real scorer fails closed: ${name}`, async t => {
  const outputDir = await directory(t), observation = correct(); mutate(observation);
  await writeFile(join(outputDir, 'reward.json'), '{"reward":1}');
  const reward = await verifyCollectOne({ outputDir, run: async () => observation });
  assert.equal(reward.reward, 0);
  for (const key of failed) assert.equal(reward.subRewards[key], 0, key);
  assert.equal((await json(join(outputDir, 'reward.json'))).reward, 0);
});

for (const [name, options] of [
  ['unknown task', { taskId: 'follow-stationary' }],
  ['missing fixture', { loadCorpus: async () => ({ version: 1, tasks: [] }) }],
  ['duplicate fixture', { loadCorpus: async () => ({ version: 1, tasks: [task, task] }) }],
  ['unreadable fixture', { loadCorpus: async () => { throw Error('fixture missing'); } }],
  ['malformed fixture', { loadCorpus: async () => ({ version: 1, tasks: [{ id: 'collect-one' }] }) }],
  ['host failure', { run: async () => { throw Error('host failed'); } }],
  ['malformed observation', { run: async () => ({ status: 'done' }) }],
  ['absent observation', { run: async () => null }],
  ['nonfinite metric', { run: async () => ({ ...correct(), wallMs: NaN }) }],
]) test(`no stale success artifact: ${name}`, async t => {
  const outputDir = await directory(t);
  for (const file of ['reward.json', 'observation.json']) await writeFile(join(outputDir, file), '{"reward":1}');
  await assert.rejects(verifyCollectOne({ outputDir, run: async () => correct(), ...options }));
  await missing(join(outputDir, 'reward.json'));
  await missing(join(outputDir, 'observation.json'));
  assert.deepEqual(await readdir(outputDir), []);
});

test('atomic replacement leaves complete JSON and no temporary files', async t => {
  const dir = await directory(t), path = join(dir, 'reward.json');
  await writeFile(path, '{"reward":0}');
  const value = { reward: 1, subRewards: { correct: 1 }, padding: 'x'.repeat(10000) };
  await atomicJSON(path, value);
  assert.deepEqual(await json(path), value);
  assert.deepEqual(await readdir(dir), ['reward.json']);
  // Failed publication must not leave a partial file or its staging file.
  const blocked = join(dir, 'blocked'); await mkdir(blocked);
  await assert.rejects(atomicJSON(blocked, value));
  assert.deepEqual((await readdir(dir)).sort(), ['blocked', 'reward.json']);
});

test('shell propagates actual unauthorized host failure nonzero, removes old reward', async t => {
  const outputDir = await directory(t);
  await writeFile(join(outputDir, 'reward.json'), '{"reward":1}');
  const result = spawnSync('bash', [new URL('./tests/test.sh', import.meta.url).pathname], {
    cwd: '/', encoding: 'utf8', timeout: 10000,
    env: { ...process.env, CRAFTMAX_JOBS_DISPOSABLE: 'no', CRAFTMAX_COLLECT_ONE_OUTPUT_DIR: outputDir },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /owned disposable server/);
  await missing(join(outputDir, 'reward.json'));
});
