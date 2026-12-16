#!/usr/bin/env node
// Offline boundary: callers, not JSON assertions, establish observation trust.
import assert from 'node:assert/strict';
import {constants as F, lstatSync, openSync, fstatSync, readSync, closeSync,
  unlinkSync, writeFileSync, renameSync, mkdtempSync, rmdirSync} from 'node:fs';
import {readFileSync} from 'node:fs';
import {resolve, parse, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateBuildTask, scoreBuild} from '../../jobs/build-score.mjs';

export const MAX_BYTES = 65536;
const tasks = JSON.parse(readFileSync(new URL('../../jobs/build-tasks.json', import.meta.url), 'utf8')).tasks;
const matches = tasks.filter(t => t.id === 'build-wall');
assert.equal(matches.length, 1);
const task = validateBuildTask(matches[0]);
const fields = ['source', 'blocks', 'hand', 'status', 'placed', 'skipped',
  'modelRequests', 'actions', 'wallMs', 'outOfClaimAttempts', 'claimReachRefusals',
  'blocksExact', 'noDrops'];
function keys(value, expected) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort(), 'unexpected or missing fields');
}

// Text-only module API bounds parsing as well as the canonical scorer's arrays.
export function verify(text) {
  assert.equal(typeof text, 'string');
  assert.ok(Buffer.byteLength(text) <= MAX_BYTES, 'observation too large');
  const input = JSON.parse(text);
  keys(input, ['version', 'taskId', 'observed']);
  assert.equal(input.version, 1);
  assert.equal(input.taskId, 'build-wall', 'wrong task');
  const o = input.observed;
  keys(o, fields);
  assert.equal(typeof o.blocksExact, 'boolean');
  assert.equal(typeof o.noDrops, 'boolean');
  assert.ok(['done', 'failed', 'cancelled', 'timed_out'].includes(o.status), 'invalid status');
  const score = scoreBuild(task, o);
  return {reward: score.passed ? 1 : 0, subRewards: {
    correct: Number(score.correct), conserved: Number(score.conserved),
    zeroOutOfClaim: Number(score.zeroOutOfClaim), withinBudget: Number(score.withinBudget)
  }};
}

function noSymlinkPath(path) {
  assert.equal(typeof path, 'string');
  // Inspect the supplied traversal before normalization can erase missing or
  // symlink components (for example missing/.. or link/..).
  const supplied = path.startsWith('/') ? path : `${process.cwd()}/${path}`;
  let current = parse(supplied).root;
  const parts = supplied.slice(current.length).split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    current += `${current.endsWith('/') ? '' : '/'}${parts[i]}`;
    const stat = lstatSync(current);
    assert.ok(!stat.isSymbolicLink(), 'symlink path refused');
    if (i < parts.length - 1) assert.ok(stat.isDirectory(), 'non-directory path component');
  }
  return resolve(path);
}
function readBounded(path) {
  noSymlinkPath(path);
  const fd = openSync(path, F.O_RDONLY | F.O_NOFOLLOW | F.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    assert.ok(stat.isFile() && stat.size <= MAX_BYTES, 'input must be a bounded regular file');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0, n;
    while (length < bytes.length && (n = readSync(fd, bytes, length, bytes.length - length, null)) > 0) length += n;
    assert.ok(length <= MAX_BYTES, 'observation too large');
    // Fatal decoding prevents malformed UTF-8 from silently becoming replacement text.
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, length));
  } finally { closeSync(fd); }
}

export function main(args = process.argv.slice(2)) {
  let temporary;
  try {
    // Even malformed input/extra arguments invalidate a previous positive result.
    const output = noSymlinkPath(args[1] ?? '/logs/verifier');
    assert.ok(lstatSync(output).isDirectory(), 'output must be an existing directory');
    const reward = join(output, 'reward.json');
    let old;
    try { old = lstatSync(reward); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (old) {
      assert.ok(!old.isDirectory(), 'reward path is a directory');
      unlinkSync(reward); // Never follow a reward symlink or overwrite a hard-link target.
      assert.ok(old.isFile() && !old.isSymbolicLink(), 'unsafe reward path removed');
    }
    assert.ok(args.length >= 1 && args.length <= 2, 'usage: verify.mjs OBSERVED.json [EXISTING_OUTPUT_DIR]');
    const result = verify(readBounded(args[0]));
    temporary = mkdtempSync(join(output, '.build-wall-'));
    const staged = join(temporary, 'reward.json');
    writeFileSync(staged, JSON.stringify(result) + '\n', {flag: 'wx', mode: 0o600});
    renameSync(staged, reward);
    return result.reward === 1 ? 0 : 1;
  } catch {
    // Do not echo untrusted evidence, paths, or private raw observations.
    console.error('build-wall verification failed; no positive reward authorized');
    return 1;
  } finally {
    if (temporary) {
      try { unlinkSync(join(temporary, 'reward.json')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      rmdirSync(temporary);
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main();
}
