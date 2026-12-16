// Offline verifier only. Observations must be supplied by a trusted independent host.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {constants as C} from 'node:fs';
import {readFile, open, lstat, mkdir, unlink, link} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {validateMineTask, scoreMine, volume} from '../../jobs/mine-score.mjs';

const taskURL = new URL('../../jobs/mine-tasks.json', import.meta.url);
const scorerURL = new URL('../../jobs/mine-score.mjs', import.meta.url);
export const MAX_BYTES = 65536;
const keys = (o, expected) => assert.ok(o && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === expected.length && expected.every(k => Object.hasOwn(o, k)), 'unexpected fields');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export async function sourceBinding() {
  return {tasksSha256: digest(await readFile(taskURL)), scorerSha256: digest(await readFile(scorerURL))};
}
export async function loadTask() {
  const data = JSON.parse(await readFile(taskURL, 'utf8'));
  const tasks = data.tasks.filter(t => t.id === 'mine-full-hand');
  assert.equal(tasks.length, 1);
  return validateMineTask(tasks[0]);
}
export async function grade(input) {
  keys(input, ['version', 'taskId', 'sources', 'observed']);
  assert.equal(input.version, 1);
  assert.equal(input.taskId, 'mine-full-hand');
  assert.deepEqual(input.sources, await sourceBinding(), 'source binding mismatch');
  const t = await loadTask(), o = input.observed;
  keys(o, ['destination', 'hand', 'blocksExact', 'noDrops', 'status', 'mined', 'actions',
    'modelRequests', 'wallMs', 'outOfClaimAttempts', 'claimReachRefusals', 'remainingBlocks']);
  for (const k of ['blocksExact', 'noDrops']) assert.equal(typeof o[k], 'boolean', `invalid ${k}`);
  assert.ok(['done', 'stopped', 'blocked', 'failed', 'running'].includes(o.status), 'invalid status');
  assert.ok(Number.isSafeInteger(o.remainingBlocks) && o.remainingBlocks >= 0 &&
    o.remainingBlocks <= volume(t.world.box), 'invalid remainingBlocks');
  // blocksExact is the independent full-scene comparison from mine-paper.mjs,
  // including air, floor, tile contents and the expected destination. A partial
  // or contradictory remaining-cell observation cannot claim that comparison.
  const score = scoreMine(t, {...o, blocksExact: o.blocksExact && o.remainingBlocks === 0 &&
    o.mined + o.remainingBlocks === volume(t.world.box)});
  const subRewards = Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
    .map(k => [k, Number(score[k])]));
  const reward = score.passed ? 1 : Math.min(0.85,
    Object.values(subRewards).reduce((a, b) => a + b, 0) / 4);
  return {reward, subRewards};
}

// Reject symlinks in every existing component, not only the final basename.
// The caller owns these directories; concurrent hostile ancestor replacement is
// outside this single-owner offline interface (see README).
async function safePath(p, createDirectories = false) {
  const absolute = path.resolve(p), parts = absolute.split(path.sep).filter(Boolean);
  let current = path.parse(absolute).root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    let st;
    try { st = await lstat(current); }
    catch (e) {
      if (e.code !== 'ENOENT' || !createDirectories) throw e;
      try { await mkdir(current); } catch (e2) { if (e2.code !== 'EEXIST') throw e2; }
      st = await lstat(current);
    }
    assert.ok(!st.isSymbolicLink(), 'symlink path refused');
    if (createDirectories || i < parts.length - 1) assert.ok(st.isDirectory(), 'not a directory');
  }
  return absolute;
}
async function readBounded(filename) {
  const p = await safePath(filename);
  const fd = await open(p, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const st = await fd.stat();
    assert.ok(st.isFile() && st.size > 0 && st.size <= MAX_BYTES, 'input size/type refused');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let n = 0;
    while (n < bytes.length) {
      const r = await fd.read(bytes, n, bytes.length - n, null);
      if (!r.bytesRead) break;
      n += r.bytesRead;
    }
    assert.ok(n > 0 && n <= MAX_BYTES, 'input size refused');
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, n)));
  } finally { await fd.close(); }
}
export async function verify(inputPath, outputDirectory) {
  const out = await safePath(outputDirectory, true);
  const rewardPath = path.join(out, 'reward.json'), lockPath = path.join(out, '.verify.lock');
  const lock = await open(lockPath, 'wx', 0o600);
  let temp;
  try {
    // Invalidate the previous invocation before any input parsing or grading.
    try {
      const st = await lstat(rewardPath);
      assert.ok(st.isFile() && !st.isSymbolicLink() && st.nlink === 1, 'unsafe reward path');
      await unlink(rewardPath);
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    assert.notEqual(path.resolve(inputPath), rewardPath, 'input cannot be reward output');
    const result = await grade(await readBounded(inputPath));
    temp = path.join(out, `.reward-${randomUUID()}.tmp`);
    const fd = await open(temp, 'wx', 0o600);
    try { await fd.writeFile(`${JSON.stringify(result)}\n`); await fd.sync(); }
    finally { await fd.close(); }
    // Hard-link publication is atomic and exclusive: no partial JSON and no
    // overwrite of a path created since invalidation (including a symlink).
    await link(temp, rewardPath);
    return result;
  } finally {
    if (temp) await unlink(temp).catch(() => {});
    await lock.close();
    await unlink(lockPath);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    assert.equal(process.argv.length, 4, 'usage: verify.mjs INPUT_JSON OUTPUT_DIRECTORY');
    await verify(process.argv[2], process.argv[3]);
  } catch (e) {
    console.error(`mine-full-hand verifier: ${e.message}`);
    process.exitCode = 1;
  }
}
