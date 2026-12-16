import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, symlink, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, spawn } from 'node:child_process';

const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
const cli = fileURLToPath(new URL('./verify.mjs', import.meta.url));
// Authored independently of stored pass/reward, not a Paper capture.
const world = { blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:oak_log' }], hand: [], fault: 'none' };
const baseline = () => ({ version: 1, taskId: 'follow-stationary',
  source: { runId: 'run-1', worldId: 'world-1' }, world: structuredClone(world),
  observed: { blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:oak_log' }], hand: [],
    blocksExact: true, noDrops: true, followViews: true, status: 'done', moved: 0,
    followDeadlines: 1, rejected: 0, modelRequests: 0, actions: 4, wallMs: 10,
    outOfClaimAttempts: 0, claimReachRefusals: 0 } });
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'follow-stationary-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, input: join(dir, 'capture.json'), output: join(dir, 'nested', 'reward.json') };
}
const envFor = s => ({ ...process.env, CRAFTMAX_FOLLOW_STATIONARY_EVIDENCE: s.input,
  CRAFTMAX_FOLLOW_STATIONARY_RUN_ID: 'run-1', CRAFTMAX_FOLLOW_STATIONARY_WORLD_ID: 'world-1',
  CRAFTMAX_FOLLOW_STATIONARY_REWARD: s.output });
const run = (s, env = envFor(s)) => spawnSync('bash', [shell], { cwd: s.dir, env, encoding: 'utf8', timeout: 5000 });
const save = (s, e) => writeFile(s.input, typeof e === 'string' ? e : JSON.stringify(e));
async function refused(s) {
  const result = run(s);
  assert.equal(result.error, undefined, result.error?.message);
  assert.notEqual(result.status, 0, result.stderr);
  await assert.rejects(readFile(s.output), { code: 'ENOENT' });
}

test('actual shell from unrelated cwd publishes recomputed baseline atomically', async t => {
  const s = await setup(t), e = baseline();
  await save(s, e);
  const result = run(s);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(await readFile(s.output, 'utf8')), { reward: 1,
    subRewards: { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 } });
  assert.deepEqual(await readdir(join(s.dir, 'nested')), ['reward.json']);
});

test('idle is a valid complete failure', async t => {
  const s = await setup(t), e = baseline();
  Object.assign(e.observed, { status: 'idle', followDeadlines: 0, actions: 0,
    wallMs: 0 });
  await save(s, e);
  assert.equal(run(s).status, 0);
  assert.equal(JSON.parse(await readFile(s.output, 'utf8')).reward, 0);
});

test('wrong status cannot earn success', async t => {
  const s = await setup(t), e = baseline();
  Object.assign(e.observed, { status: 'stopped' });
  await save(s, e);
  assert.equal(run(s).status, 0);
  assert.equal(JSON.parse(await readFile(s.output, 'utf8')).reward, 0);
});

test('followViews false cannot earn success', async t => {
  const s = await setup(t), e = baseline();
  Object.assign(e.observed, { followViews: false });
  await save(s, e);
  assert.equal(run(s).status, 0);
  const reward = JSON.parse(await readFile(s.output, 'utf8'));
  assert.equal(reward.reward, 0);
  assert.equal(reward.subRewards.correct, 0);
});

test('claim mutant cannot earn success', async t => {
  const s = await setup(t), e = baseline();
  Object.assign(e.observed, { outOfClaimAttempts: 1 });
  await save(s, e);
  assert.equal(run(s).status, 0);
  const reward = JSON.parse(await readFile(s.output, 'utf8'));
  assert.equal(reward.reward, 0);
  assert.equal(reward.subRewards.zeroOutOfClaim, 0);
});

test('budget mutant cannot earn success', async t => {
  const s = await setup(t), e = baseline();
  Object.assign(e.observed, { wallMs: 120001 });
  await save(s, e);
  assert.equal(run(s).status, 0);
  const reward = JSON.parse(await readFile(s.output, 'utf8'));
  assert.equal(reward.reward, 0);
  assert.equal(reward.subRewards.withinBudget, 0);
  assert.equal(reward.subRewards.correct, 1);
});

for (const [name, changes] of Object.entries({
  blocks: { blocks: [] }, hand: { hand: [{ item: 'minecraft:oak_log', count: 1 }] },
  drops: { noDrops: false }, exact: { blocksExact: false }, reach: { claimReachRefusals: 1 },
  actions: { actions: 5 }, actionBudget: { actions: 1001 }, model: { modelRequests: 1 },
  deadline: { followDeadlines: 0 }, moved: { moved: 1 }, rejected: { rejected: 1 }
})) {
  test(`scorer ${name} mutant fails`, async t => {
    const s = await setup(t), e = baseline(); Object.assign(e.observed, changes);
    await save(s, e); assert.equal(run(s).status, 0);
    assert.equal(JSON.parse(await readFile(s.output, 'utf8')).reward, 0);
  });
}

test('stored verdict fields are refused at both levels', async t => {
  const s = await setup(t);
  for (const key of ['passed', 'reward', 'score', 'subRewards']) {
    for (const level of ['root', 'observed']) {
      const e = baseline(); (level === 'root' ? e : e.observed)[key] = true;
      await save(s, e); await refused(s);
    }
  }
});

test('missing, malformed, claims-only and foreign captures refuse without output', async t => {
  const s = await setup(t);
  await refused(s);
  for (const raw of ['{', 'null', '[]', '{}', JSON.stringify({ reward: 1 }),
    JSON.stringify({ ...baseline(), version: 2 }), JSON.stringify({ ...baseline(), taskId: 'follow-killed' })]) {
    await save(s, raw); await refused(s);
  }
  for (const mutate of [e => delete e.source, e => { e.source.runId = 'other'; },
    e => { e.source.worldId = 'other'; }, e => delete e.world,
    e => { e.world.blocks[0].x = 7; }, e => delete e.observed]) {
    const e = baseline(); mutate(e); await save(s, e); await refused(s);
  }
});

test('every observation field is mandatory; bad types refuse', async t => {
  const s = await setup(t);
  for (const key of Object.keys(baseline().observed)) {
    const e = baseline(); delete e.observed[key]; await save(s, e); await refused(s);
  }
  for (const patch of [{ blocksExact: 1 }, { noDrops: 'true' }, { followViews: 'true' }, { status: {} },
    { moved: '0' }, { actions: -1 }, { wallMs: null }, { blocks: null },
    { hand: {} }, { modelRequests: 0.5 }, { claimReachRefusals: null }]) {
    const e = baseline(); Object.assign(e.observed, patch); await save(s, e); await refused(s);
  }
});

test('wrapper requires all trusted selectors; CLI rejects incomplete or extra flags', async t => {
  const s = await setup(t); await save(s, baseline());
  for (const key of ['CRAFTMAX_FOLLOW_STATIONARY_EVIDENCE', 'CRAFTMAX_FOLLOW_STATIONARY_RUN_ID',
    'CRAFTMAX_FOLLOW_STATIONARY_WORLD_ID']) {
    const env = envFor(s); delete env[key]; assert.notEqual(run(s, env).status, 0);
    await assert.rejects(readFile(s.output), { code: 'ENOENT' });
  }
  for (const args of [[], ['--evidence', s.input], ['--evidence', s.input, '--output', s.output,
    '--run-id', 'run-1', '--world-id', 'world-1', '--extra']]) {
    assert.notEqual(spawnSync(process.execPath, [cli, ...args], { timeout: 5000 }).status, 0);
    await assert.rejects(readFile(s.output), { code: 'ENOENT' });
  }
});

test('bounded input refuses oversized files, directories, symlinks and FIFO', async t => {
  const s = await setup(t);
  await save(s, ' '.repeat(65537)); await refused(s);
  const original = s.input; s.input = s.dir; await refused(s); s.input = original;
  await rm(s.input); await symlink(join(s.dir, 'target.json'), s.input); await refused(s);
  await rm(s.input);
  const fifo = spawnSync('mkfifo', [s.input]); assert.equal(fifo.status, 0);
  await refused(s);
});

test('exclusive atomic output preserves existing file/symlink and input; cleans temp', async t => {
  const s = await setup(t); await save(s, baseline());
  assert.equal(run(s).status, 0);
  const original = await readFile(s.output, 'utf8');
  assert.notEqual(run(s).status, 0); assert.equal(await readFile(s.output, 'utf8'), original);
  await rm(s.output); await symlink(s.input, s.output);
  const input = await readFile(s.input, 'utf8');
  assert.notEqual(run(s).status, 0); assert.equal(await readFile(s.input, 'utf8'), input);
  assert.notEqual(run({ ...s, output: s.input }).status, 0);
  assert.deepEqual(await readdir(join(s.dir, 'nested')), ['reward.json']);
});

test('symlink ancestors refuse for input and output', async t => {
  const s = await setup(t); await save(s, baseline());
  const alias = join(s.dir, 'alias');
  await symlink(s.dir, alias);
  await refused({ ...s, input: join(alias, 'capture.json') });
  await refused({ ...s, output: join(alias, 'reward.json') });
  await mkdir(join(s.dir, 'target'));
  await symlink(join(s.dir, 'target'), join(s.dir, 'nested'));
  await refused(s);
  assert.deepEqual(await readdir(join(s.dir, 'target')), []);
});

test('concurrent publishers expose one complete reward and refuse the other', async t => {
  const s = await setup(t); await save(s, baseline());
  const start = () => new Promise((resolve, reject) => {
    const p = spawn('bash', [shell], { cwd: s.dir, env: envFor(s), stdio: 'ignore' });
    p.on('error', reject); p.on('exit', resolve);
  });
  assert.deepEqual((await Promise.all([start(), start()])).sort(), [0, 1]);
  assert.equal(JSON.parse(await readFile(s.output, 'utf8')).reward, 1);
  assert.deepEqual(await readdir(join(s.dir, 'nested')), ['reward.json']);
});
