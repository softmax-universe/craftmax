#!/usr/bin/env node
// Local packaging only: the caller, not this JSON schema, establishes trust.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateCorpus, scoreTask } from '../../jobs/score.mjs';

export const MAX_BYTES = 64 * 1024;
const corpus = validateCorpus(JSON.parse(fs.readFileSync(new URL('../../jobs/tasks.json', import.meta.url), 'utf8')));
const task = corpus.tasks.find(t => t.id === 'haul-count');
assert.ok(task, 'saved haul-count task missing');
const fields = ['source', 'destination', 'hand', 'status', 'moved', 'actions', 'wallMs',
  'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'blocksExact', 'noDrops'];
function exactKeys(value, names) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'expected object');
  assert.deepEqual(Object.keys(value).sort(), [...names].sort(), 'incomplete or unknown evidence');
}

export function verifyObservation(input) {
  // Also bound module callers; nonfinite values must not silently become JSON null.
  const text = JSON.stringify(input, (_k, v) => {
    assert.ok(typeof v !== 'number' || Number.isFinite(v), 'nonfinite evidence');
    return v;
  });
  assert.ok(typeof text === 'string' && Buffer.byteLength(text) <= MAX_BYTES, 'oversized evidence');
  exactKeys(input, ['version', 'taskId', 'observed']);
  assert.equal(input.version, 1, 'unsupported version');
  assert.equal(input.taskId, task.id, 'wrong task identity');
  exactKeys(input.observed, fields);
  for (const key of ['blocksExact', 'noDrops']) assert.equal(typeof input.observed[key], 'boolean');
  assert.ok(['done', 'needs-help'].includes(input.observed.status), 'invalid status');
  const score = scoreTask(task, input.observed);
  return { taskId: task.id, reward: Number(score.passed), subRewards: {
    correct: Number(score.correct), conserved: Number(score.conserved),
    zeroOutOfClaim: Number(score.zeroOutOfClaim), withinBudget: Number(score.withinBudget)
  }, score };
}

// Reject symlinks at every existing component; this is for stable local paths,
// not a sandbox against a concurrent malicious directory renamer.
function checkedPath(name) {
  assert.ok(typeof name === 'string' && name.length > 0 && name.length <= 4096, 'invalid path');
  assert.ok(!name.split(path.sep).includes('..'), 'parent traversal refused');
  const absolute = path.resolve(name);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    assert.ok(!fs.lstatSync(current).isSymbolicLink(), 'symlink path refused');
  }
  return absolute;
}
function regular(stat) {
  assert.ok(stat.isFile() && stat.nlink === 1, 'expected single-link regular file');
}
function readInput(name) {
  const input = checkedPath(name);
  const fd = fs.openSync(input, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    regular(stat);
    assert.ok(stat.size > 0 && stat.size <= MAX_BYTES, 'invalid input size');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < bytes.length) {
      const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (!n) break;
      size += n;
    }
    assert.ok(size > 0 && size <= MAX_BYTES, 'invalid input size');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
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
    assert.ok(args.length >= 2, 'usage: verify.mjs INPUT_JSON EXISTING_OUTPUT_DIRECTORY');
    const directory = checkedPath(args[1]);
    assert.ok(fs.statSync(directory).isDirectory(), 'output must be a directory');
    const output = path.join(directory, 'reward.json');
    // Never erase the input when the caller confuses input and output paths.
    assert.notEqual(path.resolve(args[0]), output, 'input/output collision');
    let previous;
    try { previous = fs.lstatSync(output); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (previous) {
      // Includes dangling links; unlink without ever following the target.
      if (previous.isSymbolicLink()) { fs.unlinkSync(output); throw new Error('symlink output refused'); }
      assert.ok(previous.isFile(), 'nonregular output refused');
      fs.unlinkSync(output); // Removing a hard link does not mutate its other names.
    }
    assert.equal(args.length, 2, 'unexpected arguments');
    const result = verifyObservation(readInput(args[0]));
    publish(directory, result);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return result.reward === 1 ? 0 : 1;
  } catch {
    // Do not echo private input, paths, or parser excerpts.
    process.stderr.write('haul-count verifier: invalid input or unsafe output; no reward published\n');
    return 2;
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}
