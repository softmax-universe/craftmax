#!/usr/bin/env node
// Verifier-only offline fixture. The external harness owns observation trust.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {constants as F, readFileSync, lstatSync, openSync, fstatSync, readSync,
  closeSync, unlinkSync, writeFileSync, fsyncSync, linkSync} from 'node:fs';
import {resolve, parse, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateBuildTask, scoreBuild} from '../../jobs/build-score.mjs';

export const MAX_BYTES = 65536;
const tasks = JSON.parse(readFileSync(new URL('../../jobs/build-tasks.json', import.meta.url))).tasks;
const matches = tasks.filter(t => t.id === 'build-pillar');
assert.equal(matches.length, 1);
const task = validateBuildTask(matches[0]);
const hash = x => createHash('sha256').update(x).digest('hex');
export const binding = Object.freeze({taskId: task.id,
  taskSha256: hash(JSON.stringify(task)),
  scorerSha256: hash(readFileSync(new URL('../../jobs/build-score.mjs', import.meta.url))),
  source: Object.freeze({...task.job.params.source})});
const fields = ['source', 'blocks', 'hand', 'status', 'placed', 'skipped', 'actions',
  'wallMs', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'blocksExact', 'noDrops'];
function keys(value, expected) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'object required');
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort(), 'unexpected/missing fields');
}
export function grade(text) {
  assert.equal(typeof text, 'string');
  assert.ok(Buffer.byteLength(text) <= MAX_BYTES, 'observation too large');
  const input = JSON.parse(text);
  keys(input, ['version', 'binding', 'observation']);
  assert.equal(input.version, 1);
  assert.deepEqual(input.binding, binding, 'foreign task/source/scorer');
  const o = input.observation;
  keys(o, fields);
  for (const key of ['blocksExact', 'noDrops']) assert.equal(typeof o[key], 'boolean');
  assert.ok(['done', 'failed', 'cancelled', 'timed_out'].includes(o.status), 'invalid status');
  const score = scoreBuild(task, o);
  const subRewards = Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
    .map(key => [key, Number(score[key])]));
  // Binary saved-exam pass, not an agent-supplied reward or partial credit.
  return {reward: Number(score.passed), subRewards};
}
function safePath(filename) {
  assert.equal(typeof filename, 'string');
  // Inspect before resolving: normalization must not erase a symlink/.. traversal.
  const supplied = filename.startsWith('/') ? filename : `${process.cwd()}/${filename}`;
  let current = parse(supplied).root;
  const parts = supplied.slice(current.length).split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    current += `${current.endsWith('/') ? '' : '/'}${parts[i]}`;
    const stat = lstatSync(current);
    assert.ok(!stat.isSymbolicLink(), 'symlink path refused');
    if (i < parts.length - 1) assert.ok(stat.isDirectory(), 'directory required');
  }
  return resolve(filename);
}
function readBounded(filename) {
  safePath(filename);
  const fd = openSync(filename, F.O_RDONLY | F.O_NOFOLLOW | F.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    assert.ok(stat.isFile() && stat.size <= MAX_BYTES, 'bounded regular input required');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0, n;
    while (length < bytes.length && (n = readSync(fd, bytes, length, bytes.length - length, null)) > 0) length += n;
    assert.ok(length <= MAX_BYTES, 'observation too large');
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, length));
  } finally { closeSync(fd); }
}
function clearReward(filename) {
  let stat;
  try { stat = lstatSync(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!stat) return;
  assert.ok(!stat.isDirectory(), 'reward is a directory');
  unlinkSync(filename); // Remove the entry, never follow symlinks or modify hardlink targets.
  assert.ok(stat.isFile() && stat.nlink === 1, 'unsafe old reward removed');
}
export function main(args = process.argv.slice(2)) {
  let lock, lockPath, temporary;
  try {
    const output = safePath(args[1] ?? '/logs/verifier');
    assert.ok(lstatSync(output).isDirectory(), 'existing output directory required');
    lockPath = join(output, '.build-pillar.lock');
    lock = openSync(lockPath, F.O_WRONLY | F.O_CREAT | F.O_EXCL | F.O_NOFOLLOW, 0o600);
    const reward = join(output, 'reward.json');
    clearReward(reward);
    assert.ok(args.length >= 1 && args.length <= 2, 'usage: verify.mjs OBSERVATION_JSON [OUTPUT_DIRECTORY]');
    const result = grade(readBounded(args[0]));
    temporary = join(output, `.reward-${randomUUID()}.tmp`);
    const fd = openSync(temporary, F.O_WRONLY | F.O_CREAT | F.O_EXCL | F.O_NOFOLLOW, 0o600);
    try { writeFileSync(fd, JSON.stringify(result) + '\n'); fsyncSync(fd); }
    finally { closeSync(fd); }
    linkSync(temporary, reward); // Atomic, exclusive publication: never overwrite a raced destination.
    return 0; // Valid failed exam still produces reward=0. Invalid evidence exits nonzero.
  } catch {
    console.error('build-pillar verifier: invalid evidence or unsafe output');
    return 1;
  } finally {
    if (temporary) { try { unlinkSync(temporary); } catch {} }
    if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main();
