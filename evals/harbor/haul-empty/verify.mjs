// Offline trusted-observation adapter; the saved-job scorer remains authoritative.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCorpus, scoreTask } from '../../jobs/score.mjs';

export const MAX_BYTES = 16 * 1024;
const fields = ['source', 'destination', 'hand', 'status', 'moved', 'actions',
  'wallMs', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'blocksExact', 'noDrops'];
const exactKeys = (value, expected) => value !== null && typeof value === 'object'
  && !Array.isArray(value) && Object.keys(value).length === expected.length
  && expected.every(key => Object.hasOwn(value, key));
const corpus = validateCorpus(JSON.parse(fs.readFileSync(new URL('../../jobs/tasks.json', import.meta.url), 'utf8')));
const task = corpus.tasks.find(row => row.id === 'haul-empty');
assert.ok(task, 'missing shipped haul-empty task');

export function verify(value) {
  assert.ok(exactKeys(value, ['taskId', 'observed']) && value.taskId === task.id, 'invalid task envelope');
  const observed = value.observed;
  assert.ok(exactKeys(observed, fields), 'missing or extra observation fields');
  assert.ok(typeof observed.status === 'string', 'invalid status');
  for (const key of ['blocksExact', 'noDrops']) assert.equal(typeof observed[key], 'boolean', `invalid ${key}`);
  const score = scoreTask(task, observed);
  return { reward: score.passed ? 1 : 0, subRewards: {
    correct: Number(score.correct), conserved: Number(score.conserved),
    zeroOutOfClaim: Number(score.zeroOutOfClaim), withinBudget: Number(score.withinBudget),
  } };
}

// Reject symlink components, not just the leaf. The harness owns these paths;
// this is not a sandbox against a concurrent hostile filesystem writer.
function safePath(value) {
  const absolute = path.resolve(value);
  let current = path.parse(absolute).root;
  for (const component of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    try { assert.ok(!fs.lstatSync(current).isSymbolicLink(), 'symlink path refused'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return absolute;
}

export function readObservation(filename) {
  const fd = fs.openSync(safePath(filename), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_BYTES, 'invalid observation file size/type');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = fs.readSync(fd, buffer, length, buffer.length - length, null);
      if (!count) break;
      length += count;
    }
    assert.ok(length > 0 && length <= MAX_BYTES, 'observation too large');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
  } finally { fs.closeSync(fd); }
}

const zero = () => ({ reward: 0, subRewards: { correct: 0, conserved: 0, zeroOutOfClaim: 0, withinBudget: 0 } });
function atomicReward(directory, value) {
  const temporary = fs.mkdtempSync(path.join(directory, '.haul-empty-'));
  try {
    const filename = path.join(temporary, 'reward.json');
    fs.writeFileSync(filename, `${JSON.stringify(value)}\n`, { flag: 'wx', mode: 0o600 });
    fs.renameSync(filename, path.join(directory, 'reward.json'));
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
}

export function run(input, output) {
  const directory = safePath(output);
  fs.mkdirSync(directory, { recursive: true });
  assert.ok(fs.statSync(directory).isDirectory(), 'reward output must be a directory');
  // Replace, never follow, a pre-existing reward symlink. Reset before reading
  // anything caller-controlled so invalid/missing evidence cannot retain credit.
  atomicReward(directory, zero());
  assert.notEqual(path.resolve(input), path.join(directory, 'reward.json'), 'input cannot be reward output');
  const reward = verify(readObservation(input));
  atomicReward(directory, reward);
  return reward.reward === 1 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , input, output = '/logs/verifier', ...extra] = process.argv;
    // Even argument errors clear the selected output's prior reward.
    if (!input || extra.length) {
      run('', output);
      throw new Error('usage: verify.mjs OBSERVATION_JSON [REWARD_DIRECTORY]');
    }
    process.exitCode = run(input, output);
  } catch {
    console.error('haul-empty verifier rejected input or output path');
    process.exitCode = 1;
  }
}
