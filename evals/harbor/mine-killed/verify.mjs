#!/usr/bin/env node
// Offline packaging only: the caller must supply trusted host observations.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFaultTask, scoreFault } from '../../jobs/fault-score.mjs';

export const MAX_BYTES = 64 * 1024;
const corpus = JSON.parse(fs.readFileSync(new URL('../../jobs/fault-tasks.json', import.meta.url)));
const matches = corpus.tasks.filter(t => t.id === 'mine-killed');
assert.equal(matches.length, 1);
const task = validateFaultTask(matches[0]);
assert.equal(task.job.kind, 'mine');

export function verify(observation) {
  assert.ok(observation && typeof observation === 'object' && !Array.isArray(observation));
  // JSON accepts exponents overflowing to Infinity. Reject these even in ignored fields.
  const pending = [observation];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'number') assert.ok(Number.isFinite(value));
    else if (value && typeof value === 'object') pending.push(...Object.values(value));
  }
  const score = scoreFault(task, observation);
  return {
    reward: Number(score.passed),
    subRewards: Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
      .map(k => [k, Number(score[k])])),
  };
}

// Reject symlinks in every component, not only the final file. Directories are
// caller-owned and must not be concurrently renamed/replaced during verification.
function checkedPath(name) {
  assert.ok(typeof name === 'string' && name.length > 0 && !name.includes('\0'));
  const absolute = path.resolve(name);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    assert.ok(!fs.lstatSync(current).isSymbolicLink(), 'symlink path refused');
  }
  return absolute;
}

function readObservation(name) {
  const input = checkedPath(name);
  const fd = fs.openSync(input, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.size <= MAX_BYTES, 'observation must be a bounded regular file');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < bytes.length) {
      const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (!n) break;
      size += n;
    }
    assert.ok(size <= MAX_BYTES, 'observation too large');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
  } finally {
    fs.closeSync(fd);
  }
}

function rewardWriter(directory) {
  const dir = checkedPath(directory);
  assert.ok(fs.statSync(dir).isDirectory(), 'reward directory must already exist');
  const target = path.join(dir, 'reward.json');
  function checkTarget() {
    try {
      const stat = fs.lstatSync(target);
      assert.ok(stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink(), 'unsafe reward path');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  checkTarget();
  return reward => {
    checkTarget();
    const tmp = fs.mkdtempSync(path.join(dir, '.mine-killed-'));
    try {
      const file = path.join(tmp, 'reward.json');
      fs.writeFileSync(file, JSON.stringify(reward) + '\n', { flag: 'wx', mode: 0o600 });
      fs.renameSync(file, target);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
}

export function main(args) {
  try {
    // Clear a stale positive atomically before argument/input validation. A bad
    // output path is refused without following or mutating its external target.
    const write = rewardWriter(args[1] ?? '/logs/verifier');
    write({ reward: 0, subRewards: {} });
    assert.equal(args.length, 2, 'expected observation path and verifier directory');
    const result = verify(readObservation(args[0]));
    write(result);
    return result.reward === 1 ? 0 : 1;
  } catch {
    console.error('mine-killed: invalid input or unsafe verifier path');
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
