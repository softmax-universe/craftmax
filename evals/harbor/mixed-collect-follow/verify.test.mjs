import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const entry = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
const hash = s => createHash('sha256').update(s).digest('hex');
const catalog = JSON.parse(await readFile(new URL('../../jobs/small-saved-tasks.json', import.meta.url)));
const task = catalog.tasks.find(t => t.id === 'mixed-collect-follow');
const source = { taskSha256: hash(JSON.stringify(task)), scorerSha256: hash(await readFile(new URL('../../jobs/small-saved-score.mjs', import.meta.url))) };
// Independently authored unit observations; never a fabricated Paper capture.
const good = () => ({ version: 1, taskId: 'mixed-collect-follow', source: { ...source }, observation: {
  blocks: [{ x: 2, y: 78, z: 0, block: 'minecraft:air' }, { x: 8, y: 78, z: 3, block: 'minecraft:oak_log' }],
  hand: [{ item: 'minecraft:oak_log', count: 1 }], status: 'done', moved: 1,
  followDeadlines: 2, rejected: 0, modelRequests: 0, actions: 13, wallMs: 100,
  blocksExact: true, noDrops: true, followViews: true, outOfClaimAttempts: 0, claimReachRefusals: 0
} });
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'mixed-harbor-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = join(root, 'evidence.json'), output = join(root, 'verifier');
  await mkdir(output);
  return { root, input, output };
}
function run(f, env = {}) {
  return spawnSync('bash', [entry], { cwd: f.root, encoding: 'utf8', timeout: 5000,
    env: { ...process.env, CRAFTMAX_HARBOR_EVIDENCE: f.input, CRAFTMAX_HARBOR_OUTPUT: f.output, ...env } });
}
async function graded(t, data) {
  const f = await fixture(t);
  const raw = JSON.stringify(data);
  await writeFile(f.input, raw);
  const r = run(f);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(await readFile(f.input, 'utf8'), raw, 'evidence stays unchanged');
  assert.deepEqual(await readdir(f.output), ['reward.json']);
  const reward = JSON.parse(await readFile(join(f.output, 'reward.json'), 'utf8'));
  assert.deepEqual(Object.keys(reward).sort(), ['reward', 'subRewards']);
  assert.deepEqual(Object.keys(reward.subRewards).sort(), ['conserved', 'correct', 'withinBudget', 'zeroOutOfClaim']);
  return reward;
}
test('actual shell entrypoint scores exact authored mixed scene and writes only reward', async t => {
  assert.deepEqual(await graded(t, good()), { reward: 1, subRewards: { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 } });
});
test('missing second follow fails despite correct collection', async t => {
  const d = good(); d.observation.followDeadlines = 1;
  const r = await graded(t, d); assert.equal(r.reward, 0); assert.equal(r.subRewards.correct, 0);
});
test('semantic mutants are recomputed by shared scorer through shell', async t => {
  const mutants = [
    ['conserved', o => o.hand[0].count = 2],
    ['conserved', o => o.noDrops = false],
    ['conserved', o => o.blocksExact = false],
    ['zeroOutOfClaim', o => o.outOfClaimAttempts = 1],
    ['zeroOutOfClaim', o => o.claimReachRefusals = 1],
    ['withinBudget', o => o.wallMs = 120001],
    ['withinBudget', o => o.actions = 1001],
    ['withinBudget', o => o.modelRequests = 1],
    ['correct', o => o.blocks[1].block = 'minecraft:air'],
    ['correct', o => o.followViews = false],
    ['correct', o => o.status = 'stopped'],
    ['correct', o => o.actions = 14],
    ['correct', o => o.moved = 0],
    ['correct', o => o.rejected = 1]
  ];
  for (const [axis, mutate] of mutants) {
    const d = good(); mutate(d.observation);
    const r = await graded(t, d); assert.equal(r.reward, 0); assert.equal(r.subRewards[axis], 0);
  }
});
test('invalid envelopes/fields/metrics and claimed grades never create output', async t => {
  const mutations = [
    d => d.taskId = 'collect-one', d => d.version = 2,
    d => d.source.taskSha256 = '0'.repeat(64), d => d.source.scorerSha256 = '0'.repeat(64),
    d => d.source.extra = true, d => d.passed = true, d => d.reward = 1,
    d => d.observation.passed = true, d => d.observation.subRewards = {},
    d => delete d.observation.followDeadlines, d => d.observation.actions = '13',
    d => d.observation.actions = -1, d => d.observation.actions = 1.5,
    d => d.observation.actions = Number.MAX_SAFE_INTEGER + 1,
    d => d.observation.wallMs = null, d => d.observation.noDrops = 'true',
    d => d.observation.status = {}, d => d.observation.hand[0].count = 65,
    d => d.observation.blocks.push({ ...d.observation.blocks[0] }),
    d => d.observation.blocks[0].x = 9,
    d => d.observation = null
  ];
  for (const mutate of mutations) {
    const f = await fixture(t), d = good(); mutate(d);
    await writeFile(f.input, JSON.stringify(d));
    assert.notEqual(run(f).status, 0);
    assert.deepEqual(await readdir(f.output), []);
  }
});
test('malformed, empty, oversized, missing, directory and FIFO evidence fail bounded', async t => {
  for (const raw of ['', '{', 'null', '[]', 'x'.repeat(65537), JSON.stringify(good()) + ' '.repeat(65536)]) {
    const f = await fixture(t); await writeFile(f.input, raw);
    assert.notEqual(run(f).status, 0); assert.deepEqual(await readdir(f.output), []);
  }
  for (const kind of ['missing', 'directory', 'fifo']) {
    const f = await fixture(t);
    if (kind === 'directory') await mkdir(f.input);
    if (kind === 'fifo') assert.equal(spawnSync('mkfifo', [f.input]).status, 0);
    const r = run(f); assert.equal(r.error, undefined); assert.notEqual(r.status, 0);
    assert.deepEqual(await readdir(f.output), []);
  }
});
test('symlink evidence, ancestor and output paths rejected without touching targets', async t => {
  for (const kind of ['input', 'input-parent', 'output', 'output-parent', 'reward']) {
    const f = await fixture(t), target = join(f.root, 'target');
    await writeFile(f.input, JSON.stringify(good())); await writeFile(target, 'sentinel');
    if (kind === 'input') { await rm(f.input); await symlink(target, f.input); }
    if (kind === 'input-parent') { await symlink(f.root, join(f.root, 'alias')); f.input = join(f.root, 'alias/evidence.json'); }
    if (kind === 'output') { await symlink(f.output, join(f.root, 'alias')); f.output = join(f.root, 'alias'); }
    if (kind === 'output-parent') { await symlink(f.root, join(f.root, 'alias')); f.output = join(f.root, 'alias/verifier'); }
    if (kind === 'reward') await symlink(target, join(f.output, 'reward.json'));
    assert.notEqual(run(f).status, 0); assert.equal(await readFile(target, 'utf8'), 'sentinel');
  }
});
test('existing output never overwritten; concurrent writers have one exclusive winner', async t => {
  const f = await fixture(t); await writeFile(f.input, JSON.stringify(good()));
  const target = join(f.output, 'reward.json'); await writeFile(target, 'existing');
  assert.notEqual(run(f).status, 0); assert.equal(await readFile(target, 'utf8'), 'existing');
  await rm(target);
  // Spawn together rather than serial retries to exercise O_EXCL admission.
  const { spawn } = await import('node:child_process');
  const launch = () => new Promise(resolve => {
    const p = spawn('bash', [entry], { cwd: f.root, env: { ...process.env, CRAFTMAX_HARBOR_EVIDENCE: f.input, CRAFTMAX_HARBOR_OUTPUT: f.output }, stdio: 'ignore' });
    p.on('exit', code => resolve(code));
  });
  assert.deepEqual((await Promise.all([launch(), launch()])).sort(), [0, 1]);
  assert.equal(JSON.parse(await readFile(target, 'utf8')).reward, 1);
});
test('missing configuration/output directory fails instead of creating arbitrary directories', async t => {
  const f = await fixture(t); await writeFile(f.input, JSON.stringify(good()));
  assert.notEqual(run(f, { CRAFTMAX_HARBOR_EVIDENCE: '' }).status, 0);
  assert.notEqual(run(f, { CRAFTMAX_HARBOR_OUTPUT: join(f.root, 'absent') }).status, 0);
  assert.deepEqual(await readdir(f.output), []);
});
