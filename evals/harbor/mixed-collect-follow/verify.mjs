// Host-attached, read-only saved-exam adapter. No executor or world connection.
import assert from 'node:assert/strict';
import { constants as C } from 'node:fs';
import { open, lstat, readFile } from 'node:fs/promises';
import { resolve, parse, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { scoreSmallSaved } from '../../jobs/small-saved-score.mjs';

const TASK_ID = 'mixed-collect-follow';
const MAX_BYTES = 65536;
const taskURL = new URL('../../jobs/small-saved-tasks.json', import.meta.url);
const scorerURL = new URL('../../jobs/small-saved-score.mjs', import.meta.url);
const keys = (o, names) => o && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === names.length && names.every(k => Object.hasOwn(o, k));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Trusted host owns these directories; reject static symlinks in every component.
// This is not an adversarial filesystem sandbox or a capture authenticator.
async function plainPath(path) {
  const absolute = resolve(path);
  let cursor = parse(absolute).root;
  for (const part of absolute.slice(cursor.length).split('/').filter(Boolean)) {
    cursor = join(cursor, part);
    assert.ok(!(await lstat(cursor)).isSymbolicLink(), 'symlink path forbidden');
  }
  return absolute;
}
async function evidence(path) {
  path = await plainPath(path);
  const fd = await open(path, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const stat = await fd.stat();
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_BYTES, 'evidence must be a bounded regular file');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await fd.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    assert.ok(size > 0 && size <= MAX_BYTES, 'evidence exceeds byte limit');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)));
  } finally { await fd.close(); }
}
export async function verify(input, outputDirectory) {
  const data = await evidence(input);
  assert.ok(keys(data, ['version', 'taskId', 'source', 'observation']), 'invalid evidence envelope');
  assert.equal(data.version, 1);
  assert.equal(data.taskId, TASK_ID, 'wrong task');
  const [catalogBytes, scorerBytes] = await Promise.all([readFile(taskURL), readFile(scorerURL)]);
  const catalog = JSON.parse(catalogBytes);
  assert.equal(catalog.version, 1);
  const tasks = catalog.tasks.filter(t => t.id === TASK_ID);
  assert.equal(tasks.length, 1);
  const task = tasks[0];
  assert.ok(keys(data.source, ['taskSha256', 'scorerSha256']), 'invalid source binding');
  // Pin only this exact task, not unrelated catalog siblings. Hashes detect drift,
  // not whether an untrusted agent authored a purported independent capture.
  assert.equal(data.source.taskSha256, sha(JSON.stringify(task)), 'task source mismatch');
  assert.equal(data.source.scorerSha256, sha(scorerBytes), 'scorer source mismatch');
  const o = data.observation;
  const fields = ['blocks', 'hand', 'status', 'moved', 'followDeadlines', 'rejected',
    'modelRequests', 'actions', 'wallMs', 'blocksExact', 'noDrops', 'followViews',
    'outOfClaimAttempts', 'claimReachRefusals'];
  assert.ok(keys(o, fields), 'invalid observation fields');
  assert.ok(['done', 'stopped', 'running'].includes(o.status), 'invalid status');
  for (const k of ['blocksExact', 'noDrops', 'followViews']) assert.equal(typeof o[k], 'boolean', `invalid ${k}`);
  const score = scoreSmallSaved(task, o);
  const subRewards = Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
    .map(k => [k, Number(score[k])]));
  const reward = { reward: Number(score.passed), subRewards };
  const directory = await plainPath(outputDirectory);
  assert.ok((await lstat(directory)).isDirectory(), 'output must be an existing directory');
  const fd = await open(join(directory, 'reward.json'), C.O_WRONLY | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW, 0o600);
  try { await fd.writeFile(`${JSON.stringify(reward)}\n`); } finally { await fd.close(); }
  return reward;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assert.equal(process.argv.length, 4, 'usage: verify.mjs EVIDENCE_JSON EXISTING_VERIFIER_DIRECTORY');
    await verify(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error(`mixed-collect-follow verifier: ${error.message}`);
    process.exitCode = 1;
  }
}
