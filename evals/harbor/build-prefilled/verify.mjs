#!/usr/bin/env node
// Offline verifier only: the caller, not this JSON format, supplies provenance.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {constants as C} from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateBuildTask, scoreBuild} from '../../jobs/build-score.mjs';

export const MAX_BYTES = 64 * 1024;
const taskBytes = await fs.readFile(new URL('../../jobs/build-tasks.json', import.meta.url));
const scorerBytes = await fs.readFile(new URL('../../jobs/build-score.mjs', import.meta.url));
const saved = JSON.parse(taskBytes).tasks.filter(t => t.id === 'build-prefilled');
assert.equal(saved.length, 1, 'exactly one saved task required');
const task = validateBuildTask(saved[0]);
const sha256 = value => createHash('sha256').update(value).digest('hex');
export const binding = Object.freeze({
  taskId: task.id,
  taskSha256: sha256(JSON.stringify(task)),
  scorerSha256: sha256(scorerBytes),
  source: Object.freeze({...task.job.params.source}),
});
const exactKeys = (value, keys) => {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'object required');
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), 'unexpected/missing fields');
};

export function grade(input) {
  exactKeys(input, ['version', 'binding', 'observation']);
  assert.equal(input.version, 1, 'unsupported observation version');
  assert.deepEqual(input.binding, binding, 'wrong task/source binding');
  const o = input.observation;
  exactKeys(o, ['source', 'blocks', 'hand', 'status', 'placed', 'skipped', 'actions',
    'wallMs', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals',
    'blocksExact', 'noDrops', 'initialCellsUnchanged']);
  for (const field of ['blocksExact', 'noDrops', 'initialCellsUnchanged']) {
    assert.equal(typeof o[field], 'boolean', `invalid ${field}`);
  }
  assert.ok(typeof o.status === 'string' && o.status.length <= 64, 'invalid status');
  const score = scoreBuild(task, o);
  const subRewards = {
    correct: Number(score.correct && o.initialCellsUnchanged),
    conserved: Number(score.conserved),
    zeroOutOfClaim: Number(score.zeroOutOfClaim),
    withinBudget: Number(score.withinBudget),
  };
  const values = Object.values(subRewards);
  const reward = values.every(v => v === 1) ? 1 : Math.min(0.85, values.reduce((a, b) => a + b, 0) / values.length);
  return {reward, subRewards};
}

// Reject symlinks in every existing component. Directories are owned by the
// trusted harness and must not be mutated concurrently by the evaluated runner.
async function realDirectory(directory) {
  const absolute = path.resolve(directory);
  assert.equal(await fs.realpath(absolute), absolute, 'symlink directory refused');
  assert.ok((await fs.lstat(absolute)).isDirectory(), 'directory required');
  return absolute;
}
async function readObservation(filename) {
  const absolute = path.resolve(filename);
  await realDirectory(path.dirname(absolute));
  const handle = await fs.open(absolute, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    assert.ok(stat.isFile() && stat.nlink === 1 && stat.size <= MAX_BYTES, 'bounded regular observation required');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    const {bytesRead} = await handle.read(bytes, 0, bytes.length, 0);
    assert.ok(bytesRead <= MAX_BYTES, 'observation too large');
    return JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'));
  } finally { await handle.close(); }
}
async function removeOldReward(filename) {
  try {
    const stat = await fs.lstat(filename);
    assert.ok(stat.isFile() && stat.nlink === 1, 'unsafe existing reward');
    await fs.unlink(filename);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export async function verify(inputPath, outputDirectory) {
  const directory = await realDirectory(outputDirectory);
  const rewardPath = path.join(directory, 'reward.json');
  const lockPath = path.join(directory, '.build-prefilled.lock');
  const lock = await fs.open(lockPath, C.O_WRONLY | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW, 0o600);
  let temporary;
  try {
    // Clear a previous positive before any input processing, including failures.
    await removeOldReward(rewardPath);
    const result = grade(await readObservation(inputPath));
    temporary = path.join(directory, `.reward-${randomUUID()}.tmp`);
    const handle = await fs.open(temporary, 'wx', 0o600);
    try { await handle.writeFile(`${JSON.stringify(result)}\n`); await handle.sync(); }
    finally { await handle.close(); }
    // Hard-link publication is atomic and refuses any existing destination.
    await fs.link(temporary, rewardPath);
    return result;
  } finally {
    if (temporary) await fs.unlink(temporary).catch(() => {});
    await lock.close();
    await fs.unlink(lockPath);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    assert.equal(process.argv.length, 4, 'usage: verify.mjs OBSERVATION_JSON EXISTING_OUTPUT_DIRECTORY');
    await verify(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error(`build-prefilled verifier: ${error.message}`);
    process.exitCode = 1;
  }
}
