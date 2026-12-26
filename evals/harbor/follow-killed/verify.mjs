// Offline verifier only. Observation provenance is supplied by a trusted harness.
import assert from 'node:assert/strict';
import { constants as C, openSync, closeSync, readSync, fstatSync, readFileSync,
  lstatSync, mkdirSync, unlinkSync, writeFileSync, fsyncSync, linkSync } from 'node:fs';
import { resolve, parse, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { validateSmallSavedTask, scoreSmallSaved } from '../../jobs/small-saved-score.mjs';

export const MAX_BYTES = 32768;
const taskFile = new URL('../../jobs/small-saved-tasks.json', import.meta.url);
const scorerFile = new URL('../../jobs/small-saved-score.mjs', import.meta.url);
const digest = url => createHash('sha256').update(readFileSync(url)).digest('hex');
const saved = JSON.parse(readFileSync(taskFile, 'utf8'));
assert.equal(saved.version, 1);
const matches = saved.tasks.filter(t => t.id === 'follow-killed');
assert.equal(matches.length, 1);
const task = validateSmallSavedTask(matches[0]);
export const SOURCE = Object.freeze({
  kind: 'independent-small-saved', taskSha256: digest(taskFile), scorerSha256: digest(scorerFile),
});
const exactKeys = (o, keys) => assert.ok(o && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k)), 'unexpected fields');
const observationKeys = ['blocks', 'hand', 'status', 'moved', 'followDeadlines', 'rejected',
  'modelRequests', 'actions', 'wallMs', 'outOfClaimAttempts', 'claimReachRefusals',
  'blocksExact', 'noDrops', 'followViews'];

export function grade(envelope) {
  exactKeys(envelope, ['version', 'taskId', 'source', 'observation']);
  assert.equal(envelope.version, 1);
  assert.equal(envelope.taskId, task.id, 'wrong task');
  assert.deepEqual(envelope.source, SOURCE, 'wrong observation source binding');
  exactKeys(envelope.observation, observationKeys);
  const o = envelope.observation;
  assert.ok(['done', 'stopped', 'idle'].includes(o.status), 'invalid status');
  for (const key of ['blocksExact', 'noDrops', 'followViews']) assert.equal(typeof o[key], 'boolean');
  const score = scoreSmallSaved(task, o);
  const subRewards = Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
    .map(k => [k, Number(score[k])]));
  const mean = Object.values(subRewards).reduce((a, b) => a + b, 0) / 4;
  return { reward: score.passed ? 1 : Math.min(0.85, mean), subRewards };
}

// Reject symlink ancestors as well as final components. These directories must
// remain harness-owned and stable during verification (not a hostile FS sandbox).
function safeDirectory(path) {
  const absolute = resolve(path);
  let current = parse(absolute).root;
  for (const part of absolute.slice(current.length).split('/').filter(Boolean)) {
    current = join(current, part);
    try { mkdirSync(current); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    assert.ok(lstatSync(current).isDirectory() && !lstatSync(current).isSymbolicLink(), 'unsafe directory');
  }
  return absolute;
}
function readBounded(path) {
  const absolute = resolve(path);
  // Do not create input parents, and reject symlink traversal.
  let current = parse(absolute).root;
  for (const part of absolute.slice(current.length).split('/')) {
    current = join(current, part);
    assert.ok(!lstatSync(current).isSymbolicLink(), 'symlink input');
  }
  const fd = openSync(absolute, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    assert.ok(st.isFile() && st.nlink === 1 && st.size > 0 && st.size <= MAX_BYTES, 'invalid input size/type');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const n = readSync(fd, bytes, length, bytes.length - length, null);
      if (n === 0) break;
      length += n;
    }
    assert.ok(length > 0 && length <= MAX_BYTES, 'oversized input');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  } finally { closeSync(fd); }
}
export function verify(input, output = '/logs/verifier') {
  const directory = safeDirectory(output);
  const rewardPath = join(directory, 'reward.json');
  const lockPath = join(directory, '.follow-killed.lock');
  const lock = openSync(lockPath, C.O_WRONLY | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW, 0o600);
  let temporary;
  try {
    // A failed later invocation must not leave a previous positive score.
    try {
      const st = lstatSync(rewardPath);
      unlinkSync(rewardPath); // unlink the entry, never follow it
      assert.ok(st.isFile() && st.nlink === 1 && !st.isSymbolicLink(), 'unsafe previous reward');
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    assert.equal(typeof input, 'string', 'observation path required');
    assert.notEqual(resolve(input), rewardPath, 'input cannot be output');
    const result = grade(readBounded(input));
    temporary = join(directory, `.reward-${randomUUID()}.tmp`);
    const fd = openSync(temporary, C.O_WRONLY | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW, 0o600);
    try { writeFileSync(fd, `${JSON.stringify(result)}\n`); fsyncSync(fd); }
    finally { closeSync(fd); }
    // Hard link publishes complete bytes atomically and refuses any existing entry.
    linkSync(temporary, rewardPath);
    return result;
  } finally {
    if (temporary) { try { unlinkSync(temporary); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
    closeSync(lock);
    unlinkSync(lockPath);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    // Validate excess args inside verify's invalidation scope too.
    const [input, output, ...extra] = process.argv.slice(2);
    verify(extra.length ? undefined : input, output);
  } catch (e) {
    console.error(`follow-killed verifier failed: ${e.message}`);
    process.exitCode = 1;
  }
}
