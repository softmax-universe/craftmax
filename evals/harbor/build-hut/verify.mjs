// Offline verifier only. Authenticity belongs to the trusted observation producer.
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateBuildTask, scoreBuild } from '../../jobs/build-score.mjs';

export const MAX_BYTES = 64 * 1024;
export const SOURCE_ID = 'craftmax/evals/jobs/build-paper.mjs';
const dimensions = ['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget'];
const keys = (o, expected) => o !== null && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === expected.length && expected.every(k => Object.hasOwn(o, k));
const zero = () => ({ reward: 0, subRewards: Object.fromEntries(dimensions.map(k => [k, 0])) });

async function task() {
  const saved = JSON.parse(await fs.readFile(new URL('../../jobs/build-tasks.json', import.meta.url), 'utf8'));
  assert.equal(saved.version, 1);
  const matches = saved.tasks.filter(t => t.id === 'build-hut');
  assert.equal(matches.length, 1);
  return validateBuildTask(matches[0]);
}

export async function grade(input) {
  const t = await task();
  assert.ok(keys(input, ['version', 'taskId', 'sourceId', 'sourcePosition', 'initial', 'observation']), 'invalid envelope');
  assert.equal(input.version, 1);
  assert.equal(input.taskId, t.id);
  assert.equal(input.sourceId, SOURCE_ID);
  assert.deepEqual(input.sourcePosition, t.job.params.source);
  assert.deepEqual(input.initial, t.world, 'initial state differs from saved exam');
  const o = input.observation;
  assert.ok(keys(o, ['source', 'blocks', 'hand', 'blocksExact', 'noDrops', 'status', 'placed',
    'skipped', 'actions', 'modelRequests', 'wallMs', 'outOfClaimAttempts', 'claimReachRefusals']), 'invalid observation');
  assert.equal(typeof o.blocksExact, 'boolean');
  assert.equal(typeof o.noDrops, 'boolean');
  assert.ok(['done', 'failed', 'killed', 'running'].includes(o.status), 'invalid status');
  const score = scoreBuild(t, o);
  const subRewards = Object.fromEntries(dimensions.map(k => [k, Number(score[k])]));
  return { reward: score.passed ? 1 : Math.min(0.85,
    Object.values(subRewards).reduce((a, b) => a + b, 0) / dimensions.length), subRewards };
}

// Reject symlinks at every component, not just the final filename. Parents are
// trusted and must not be concurrently renamed/replaced during this invocation.
async function safePath(value, directory = false) {
  assert.ok(typeof value === 'string' && value.length > 0, 'path required');
  const absolute = path.resolve(value);
  let current = path.parse(absolute).root;
  const parts = absolute.slice(current.length).split(path.sep).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    const stat = await fs.lstat(current);
    assert.ok(!stat.isSymbolicLink(), 'symlink path forbidden');
    if (i < parts.length - 1 || directory) assert.ok(stat.isDirectory(), 'directory required');
  }
  return absolute;
}

async function readObservation(filename) {
  const safe = await safePath(filename);
  const handle = await fs.open(safe, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_BYTES, 'invalid observation size/type');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    assert.ok(length > 0 && length <= MAX_BYTES, 'observation exceeds bound');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
  } finally { await handle.close(); }
}

async function publish(directory, result) {
  const temporary = path.join(directory, `.reward-${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temporary, 'wx', 0o600);
    try { await handle.writeFile(`${JSON.stringify(result)}\n`); await handle.sync(); }
    finally { await handle.close(); }
    // Hard-link publication is atomic and refuses to overwrite any existing name.
    await fs.link(temporary, path.join(directory, 'reward.json'));
  } finally { await fs.unlink(temporary).catch(() => {}); }
}

export async function verify(filename, outputDirectory) {
  const directory = await safePath(outputDirectory, true);
  assert.notEqual(path.resolve(filename), path.join(directory, 'reward.json'), 'input/output alias');
  const lock = path.join(directory, '.build-hut-verifier.lock');
  await fs.mkdir(lock, { mode: 0o700 });
  try {
    const rewardPath = path.join(directory, 'reward.json');
    // Invalidate a previous invocation before touching even a missing input.
    let unsafe = false;
    try {
      const previous = await fs.lstat(rewardPath);
      unsafe = !previous.isFile() || previous.isSymbolicLink();
      await fs.unlink(rewardPath); // never follows a symlink or modifies its target
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    let result = zero();
    let valid = false;
    try {
      assert.ok(!unsafe, 'unsafe prior reward');
      result = await grade(await readObservation(filename));
      valid = true;
    } catch { /* fail closed; no untrusted diagnostic text is emitted */ }
    await publish(directory, result);
    return valid && result.reward === 1;
  } finally { await fs.rmdir(lock); }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    assert.equal(process.argv.length, 4, `usage: ${fileURLToPath(import.meta.url)} OBSERVATION OUTPUT_DIRECTORY`);
    process.exitCode = await verify(process.argv[2], process.argv[3]) ? 0 : 1;
  } catch { console.error('build-hut verifier failed: unsafe paths, output conflict, or invalid invocation'); process.exitCode = 1; }
}
