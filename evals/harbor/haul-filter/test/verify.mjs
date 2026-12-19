#!/usr/bin/env node
// Offline fixture verifier. External capture custody is the caller's responsibility.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { validateCorpus, scoreTask } from '../../../jobs/score.mjs';

export const MAX_BYTES = 65536;
const corpus = validateCorpus(JSON.parse(fs.readFileSync(new URL('../../../jobs/tasks.json', import.meta.url), 'utf8')));
const task = corpus.tasks.find(t => t.id === 'haul-filter');
assert.ok(task, 'missing saved task');
// Pin only this saved task, not unrelated corpus rows. This binds initial scene,
// expected outcome, job and budgets; it is not authentication of a capture.
export const SOURCE_SHA256 = createHash('sha256').update(JSON.stringify(task)).digest('hex');
const fields = ['source', 'destination', 'hand', 'status', 'moved', 'actions', 'wallMs',
  'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'blocksExact', 'noDrops'];
function keys(value, expected) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}
export function verifyObservation(input) {
  const text = JSON.stringify(input, (_key, value) => {
    assert.ok(typeof value !== 'number' || Number.isFinite(value));
    return value;
  });
  assert.ok(typeof text === 'string' && Buffer.byteLength(text) <= MAX_BYTES);
  keys(input, ['version', 'taskId', 'sourceSha256', 'observed']);
  assert.equal(input.version, 1);
  assert.equal(input.taskId, task.id);
  assert.equal(input.sourceSha256, SOURCE_SHA256);
  keys(input.observed, fields);
  assert.ok(['done', 'needs-help'].includes(input.observed.status));
  for (const key of ['blocksExact', 'noDrops']) assert.equal(typeof input.observed[key], 'boolean');
  const score = scoreTask(task, input.observed);
  return { taskId: task.id, sourceSha256: SOURCE_SHA256, reward: Number(score.passed),
    subRewards: Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
      .map(key => [key, Number(score[key])])) };
}

// Stable local paths only, not a concurrent hostile filesystem sandbox.
function checkedPath(name) {
  assert.ok(typeof name === 'string' && name.length > 0 && name.length <= 4096);
  assert.ok(!name.split(path.sep).includes('..'));
  const absolute = path.resolve(name);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    assert.ok(!fs.lstatSync(current).isSymbolicLink());
  }
  return absolute;
}
function readEvidence(name) {
  const fd = fs.openSync(checkedPath(name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= MAX_BYTES);
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const n = fs.readSync(fd, buffer, size, buffer.length - size, null);
      if (!n) break;
      size += n;
    }
    assert.ok(size > 0 && size <= MAX_BYTES);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)));
  } finally { fs.closeSync(fd); }
}
function publish(directory, result) {
  const temp = path.join(directory, `.reward-${randomUUID()}.tmp`);
  let fd;
  try {
    fd = fs.openSync(temp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    fs.writeFileSync(fd, `${JSON.stringify(result)}\n`);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(temp, path.join(directory, 'reward.json'));
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(temp, { force: true });
  }
}
export function runCli(args) {
  try {
    // Identify and clear the output before validating arguments or evidence.
    // Never read evidence through a reward alias that cleanup could destroy.
    assert.ok(args.length >= 2);
    const directory = checkedPath(args[1]);
    assert.ok(fs.statSync(directory).isDirectory());
    const output = path.join(directory, 'reward.json');
    let previous;
    try { previous = fs.lstatSync(output); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (previous) {
      assert.ok(previous.isFile() || previous.isSymbolicLink());
      fs.unlinkSync(output);
      assert.ok(!previous.isSymbolicLink());
    }
    assert.equal(args.length, 2);
    assert.notEqual(path.resolve(args[0]), output);
    const result = verifyObservation(readEvidence(args[0]));
    publish(directory, result);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return result.reward === 1 ? 0 : 1;
  } catch {
    process.stderr.write('haul-filter: invalid evidence or unsafe output; no reward published\n');
    return 2;
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}
