// Offline trusted-observation adapter only: no runtime, model, or Paper execution.
import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { open, readFile, mkdir, rename, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateSmallSavedTask, scoreSmallSaved } from '../../jobs/small-saved-score.mjs';

export const MAX_INPUT_BYTES = 16384;
const taskId = 'follow-killed';
const corpus = JSON.parse(await readFile(new URL('../../jobs/small-saved-tasks.json', import.meta.url), 'utf8'));
const task = validateSmallSavedTask(corpus.tasks.find(t => t.id === taskId));
const provenance = Object.freeze({
  mode: 'offline-only', input: 'trusted-observer',
  taskSource: 'evals/jobs/small-saved-tasks.json',
  scorer: 'validateSmallSavedTask/scoreSmallSaved',
  paperProof: false, physicalReceipts: null, liveModel: null,
});
const keys = (o, fields) => o && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === fields.length && fields.every(k => Object.hasOwn(o, k));
const metrics = ['actions', 'modelRequests', 'moved', 'followDeadlines', 'rejected',
  'outOfClaimAttempts', 'claimReachRefusals', 'wallMs'];
const flags = ['blocksExact', 'noDrops', 'followViews'];
const grades = ['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget'];

export function verifyObservation(input) {
  assert.ok(keys(input, ['version', 'taskId', 'source', 'observation']), 'invalid envelope');
  assert.equal(input.version, 1, 'invalid version');
  assert.equal(input.taskId, taskId, 'foreign task');
  // This label is an admission declaration, not authentication or Paper custody.
  assert.equal(input.source, 'trusted-observer', 'untrusted observation source');
  const o = input.observation;
  assert.ok(keys(o, ['blocks', 'hand', 'status', ...metrics, ...flags]), 'incomplete observation');
  assert.ok(['done', 'stopped', 'running', 'failed'].includes(o.status), 'invalid status');
  for (const flag of flags) assert.equal(typeof o[flag], 'boolean', `invalid ${flag}`);
  const score = scoreSmallSaved(task, o);
  return { version: 1, taskId, reward: Number(score.passed),
    subRewards: Object.fromEntries(grades.map(k => [k, Number(score[k])])),
    passed: score.passed, provenance, error: null };
}

async function readBounded(path) {
  // O_NONBLOCK prevents FIFO hangs; regular-file check precedes any read.
  const fd = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await fd.stat();
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_INPUT_BYTES, 'invalid input size/type');
    const bytes = Buffer.alloc(MAX_INPUT_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await fd.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    assert.ok(length > 0 && length <= MAX_INPUT_BYTES, 'input exceeds byte budget');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  } finally { await fd.close(); }
}

async function publish(path, result) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const fd = await open(temporary, 'wx', 0o600);
    try { await fd.writeFile(`${JSON.stringify(result)}\n`); await fd.sync(); }
    finally { await fd.close(); }
    await rename(temporary, path);
  } finally { await unlink(temporary).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}

export async function runVerifier(inputPath, outputPath) {
  assert.notEqual(resolve(inputPath), resolve(outputPath), 'input and output must differ');
  let result;
  try { result = verifyObservation(await readBounded(inputPath)); }
  catch {
    result = { version: 1, taskId, reward: 0,
      subRewards: Object.fromEntries(grades.map(k => [k, 0])), passed: false,
      provenance, error: 'invalid-or-missing-observation' };
  }
  await publish(outputPath, result);
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--input' || args[2] !== '--output') {
    console.error('usage: node verify.mjs --input OBSERVATION.json --output REWARD.json');
    process.exitCode = 2;
  } else {
    try { process.exitCode = (await runVerifier(args[1], args[3])).passed ? 0 : 1; }
    catch { console.error('verifier output/argument failure'); process.exitCode = 2; }
  }
}
