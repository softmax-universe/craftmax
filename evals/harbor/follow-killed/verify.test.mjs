import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verifyObservation, runVerifier, MAX_INPUT_BYTES } from './verify.mjs';
import { validateSmallSavedTask, scoreSmallSaved } from '../../jobs/small-saved-score.mjs';

const cli = fileURLToPath(new URL('./verify.mjs', import.meta.url));
const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
const saved = JSON.parse(await readFile(new URL('../../jobs/small-saved-tasks.json', import.meta.url)));
const task = saved.tasks.find(t => t.id === 'follow-killed');
// Independent authored no-effect label, not reducer output or a physical receipt.
const baseline = () => ({ version: 1, taskId: 'follow-killed', source: 'trusted-observer', observation: {
  blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:oak_log' }], hand: [],
  status: 'stopped', moved: 0, actions: 2, modelRequests: 0, followDeadlines: 0, rejected: 1,
  blocksExact: true, noDrops: true, followViews: true,
  outOfClaimAttempts: 0, claimReachRefusals: 0, wallMs: 10,
} });
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'follow-killed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, input: join(dir, 'input.json'), output: join(dir, 'logs', 'reward.json') };
}
function invoke(input, output) {
  return spawnSync(process.execPath, [cli, '--input', input, '--output', output], { timeout: 3000 });
}

test('authored Stop-before-follow baseline reuses unchanged saved scorer', () => {
  assert.equal(validateSmallSavedTask(task), task);
  assert.equal(task.world.fault, 'kill-before-follow');
  assert.deepEqual(task.expected, { blocks: baseline().observation.blocks, hand: [], status: 'stopped',
    moved: 0, actions: 2, modelRequests: 0, followDeadlines: 0, rejected: 1 });
  const input = baseline(), before = structuredClone(input);
  const score = scoreSmallSaved(task, input.observation), result = verifyObservation(input);
  assert.equal(score.passed, true);
  assert.equal(result.reward, 1);
  for (const [k, v] of Object.entries(result.subRewards)) assert.equal(v, Number(score[k]));
  assert.deepEqual(input, before);
  assert.equal(result.provenance.mode, 'offline-only');
  assert.equal(result.provenance.paperProof, false);
  assert.equal(result.provenance.physicalReceipts, null);
  assert.equal(result.provenance.liveModel, null);
});

for (const [name, patch] of Object.entries({
  done: { status: 'done' }, running: { status: 'running' }, failed: { status: 'failed' },
  changedCell: { blocks: [{ x: 8, y: 78, z: 3, block: 'minecraft:air' }] },
  missingCell: { blocks: [] }, changedHand: { hand: [{ item: 'minecraft:oak_log', count: 1 }] },
  missingRefusal: { rejected: 0 }, wrongDeadlines: { followDeadlines: 1 }, moved: { moved: 1 },
  followViews: { followViews: false }, noDrops: { noDrops: false }, blocksExact: { blocksExact: false },
  claimAttempt: { outOfClaimAttempts: 1 }, reachRefusal: { claimReachRefusals: 1 },
  exactActions: { actions: 3 }, actionBudget: { actions: 1001 },
  wallBudget: { wallMs: 120001 }, modelBudget: { modelRequests: 1 },
})) test(`semantic negative: ${name}`, () => {
  const input = baseline(); Object.assign(input.observation, patch);
  assert.equal(verifyObservation(input).reward, 0);
  assert.equal(verifyObservation(input).passed, false);
});

test('foreign identities and helper-supplied rewards never enter scoring', () => {
  for (const patch of [{ taskId: 'collect-killed' }, { taskId: 'follow-stationary' },
    { source: 'helper' }, { version: 2 }, { reward: 1 }, { owner: 'foreign' }, { body: 'foreign' }])
    assert.throws(() => verifyObservation({ ...baseline(), ...patch }));
  assert.throws(() => verifyObservation({ ...baseline(), observation: { ...baseline().observation, reward: 1 } }));
});

test('unknown, missing and malformed observations do not become success', () => {
  for (const field of Object.keys(baseline().observation)) {
    const input = baseline(); delete input.observation[field];
    assert.throws(() => verifyObservation(input), field);
    input.observation[field] = null;
    assert.throws(() => verifyObservation(input), field);
  }
  for (const patch of [{ actions: '2' }, { wallMs: Infinity }, { rejected: -1 },
    { followViews: 'true' }, { status: 'unknown' }, { blocks: Array(9).fill(baseline().observation.blocks[0]) }]) {
    const input = baseline(); Object.assign(input.observation, patch);
    assert.throws(() => verifyObservation(input));
  }
});

test('CLI publishes complete reward atomically and shell entrypoint delegates from any cwd', async t => {
  const f = await fixture(t); await writeFile(f.input, JSON.stringify(baseline()));
  await mkdir(join(f.dir, 'logs')); await writeFile(f.output, 'stale');
  const child = spawnSync('bash', [shell], { cwd: f.dir, timeout: 3000,
    env: { ...process.env, CRAFTMAX_FOLLOW_OBSERVATION: f.input, CRAFTMAX_REWARD_PATH: f.output } });
  assert.equal(child.status, 0, child.stderr.toString());
  assert.deepEqual(JSON.parse(await readFile(f.output)), verifyObservation(baseline()));
  assert.deepEqual(await readdir(join(f.dir, 'logs')), ['reward.json']);
  const input = baseline(); input.observation.rejected = 0;
  await writeFile(f.input, JSON.stringify(input));
  assert.equal(invoke(f.input, f.output).status, 1);
  assert.equal(JSON.parse(await readFile(f.output)).reward, 0);
});

for (const kind of ['missing', 'empty', 'truncated', 'malformed', 'oversized', 'invalidUtf8', 'directory', 'symlink'])
  test(`invalid input ${kind}: nonzero CLI and replaces stale success with zero`, async t => {
    const f = await fixture(t);
    if (kind === 'directory') await mkdir(f.input);
    else if (kind === 'symlink') { await writeFile(join(f.dir, 'target'), JSON.stringify(baseline())); await symlink(join(f.dir, 'target'), f.input); }
    else if (kind !== 'missing') await writeFile(f.input, {
      empty: '', truncated: JSON.stringify(baseline()).slice(0, -2), malformed: '{x}',
      oversized: ' '.repeat(MAX_INPUT_BYTES + 1), invalidUtf8: Buffer.from([0xff]),
    }[kind]);
    await mkdir(join(f.dir, 'logs')); await writeFile(f.output, '{"reward":1}');
    const child = invoke(f.input, f.output);
    assert.equal(child.status, 1, child.stderr.toString());
    const result = JSON.parse(await readFile(f.output));
    assert.equal(result.reward, 0); assert.equal(result.error, 'invalid-or-missing-observation');
    assert.deepEqual(result.subRewards, { correct: 0, conserved: 0, zeroOutOfClaim: 0, withinBudget: 0 });
  });

test('FIFO input never hangs', async t => {
  const f = await fixture(t);
  assert.equal(spawnSync('mkfifo', [f.input]).status, 0);
  assert.equal(invoke(f.input, f.output).status, 1);
});

test('output failure and bad CLI arguments are nonzero, input is never overwritten', async t => {
  const f = await fixture(t); const bytes = JSON.stringify(baseline()); await writeFile(f.input, bytes);
  assert.equal(invoke(f.input, f.input).status, 2);
  assert.equal(await readFile(f.input, 'utf8'), bytes);
  await mkdir(f.output, { recursive: true });
  assert.equal(invoke(f.input, f.output).status, 2);
  assert.equal(spawnSync(process.execPath, [cli], { timeout: 3000 }).status, 2);
  assert.equal(spawnSync(process.execPath, [cli, '--input', f.input, '--output', f.output, '--extra'], { timeout: 3000 }).status, 2);
  await assert.rejects(() => runVerifier(f.input, f.output));
  assert.deepEqual(await readdir(join(f.dir, 'logs')), ['reward.json']);
});
