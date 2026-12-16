// Offline trusted-observation wrapper; no model, reducer, adapter or Paper execution.
import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { open, mkdir, rename, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateSmallSavedTask, scoreSmallSaved } from '../../jobs/small-saved-score.mjs';

export const MAX_BYTES = 16 * 1024;
const TASK_ID = 'collect-killed';
const corpusURL = new URL('../../jobs/small-saved-tasks.json', import.meta.url);
const metrics = ['actions', 'modelRequests', 'moved', 'followDeadlines', 'rejected',
  'outOfClaimAttempts', 'claimReachRefusals'];
const observedKeys = ['blocks', 'hand', 'status', ...metrics, 'wallMs',
  'blocksExact', 'noDrops', 'followViews'];
const exact = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

// Fixed allocation, regular files only (including symlink refusal), and one bounded read.
// O_NONBLOCK prevents FIFO input from hanging before the regular-file check.
export async function readBoundedJSON(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_BYTES, 'invalid evidence file size/type');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await file.read(bytes, used, bytes.length - used, null);
      if (!bytesRead) break;
      used += bytesRead;
    }
    assert.ok(used === stat.size && used <= MAX_BYTES, 'truncated or oversized evidence');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)));
  } finally { await file.close(); }
}

async function savedTask() {
  const corpus = await readBoundedJSON(corpusURL);
  assert.ok(corpus.version === 1 && Array.isArray(corpus.tasks) && corpus.tasks.length === 5,
    'invalid saved corpus');
  const matches = corpus.tasks.filter(t => t.id === TASK_ID);
  assert.equal(matches.length, 1, 'missing or ambiguous saved task');
  return validateSmallSavedTask(matches[0]);
}

export async function verify(evidence) {
  const task = await savedTask();
  assert.ok(exact(evidence, ['version', 'taskId', 'observed']) && evidence.version === 1
    && evidence.taskId === TASK_ID, 'invalid evidence envelope/task');
  const o = evidence.observed;
  assert.ok(exact(o, observedKeys), 'incomplete or extra observed fields');
  assert.ok(['done', 'stopped', 'running'].includes(o.status), 'invalid observed status');
  for (const key of ['blocksExact', 'noDrops', 'followViews'])
    assert.equal(typeof o[key], 'boolean', `invalid ${key}`);
  for (const key of metrics)
    assert.ok(Number.isSafeInteger(o[key]) && o[key] >= 0, `invalid ${key}`);
  assert.ok(Number.isFinite(o.wallMs) && o.wallMs >= 0, 'invalid wallMs');
  // The scorer permits a bounded subset/foreign cells; this envelope requires a full
  // census of exactly the saved cells, regardless of whether the run passed.
  assert.ok(Array.isArray(o.blocks) && o.blocks.length === task.world.blocks.length,
    'incomplete observed cells');
  for (const p of o.blocks) assert.ok(p && task.world.blocks.some(q =>
    p.x === q.x && p.y === q.y && p.z === q.z), 'foreign observed cell');
  const score = scoreSmallSaved(task, o);
  return result(score);
}

function result(score, error) {
  return {
    reward: score?.passed ? 1 : 0,
    subRewards: Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
      .map(k => [k, score?.[k] ? 1 : 0])),
    provenance: { mode: 'offline-only', taskId: TASK_ID,
      scorer: 'evals/jobs/small-saved-score.mjs#scoreSmallSaved',
      input: 'trusted-observed-state', paperExecuted: false, productionQualified: false },
    validEvidence: !error,
    ...(error ? { error: 'invalid-evidence' } : {}),
  };
}

export async function writeReward(path, reward) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const file = await open(temporary, 'wx', 0o600);
    try { await file.writeFile(`${JSON.stringify(reward)}\n`); await file.sync(); }
    finally { await file.close(); }
    await rename(temporary, path);
  } finally { await unlink(temporary).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}

export async function main(args) {
  assert.ok(args.length === 2 || (args.length === 3 && args[2] === '--harbor'),
    'usage: node verify.mjs TRUSTED_EVIDENCE.json REWARD.json [--harbor]');
  const harbor = args[2] === '--harbor';
  const [input, output] = args.slice(0, 2).map(p => resolve(p));
  assert.notEqual(input, output, 'input and output must differ');
  let reward;
  try { reward = await verify(await readBoundedJSON(input)); }
  catch { reward = result(null, true); }
  if (harbor) {
    // Harbor consumes Dict[str, float], not the rich offline report. Publish
    // details first; reward.json is the final atomic completion marker.
    await writeReward(`${output}.details.json`, reward);
    await writeReward(output, { reward: reward.reward, ...reward.subRewards });
  } else await writeReward(output, reward);
  return reward.reward === 1 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(() => {
    console.error('collect-killed verifier failed (usage or reward publication)');
    process.exitCode = 1;
  });
}
