#!/usr/bin/env node
// Offline only: the external harness, not this schema, establishes observation trust.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateMineTask, scoreMine } from '../../jobs/mine-score.mjs';

export const MAX_BYTES = 65536;
const corpus = JSON.parse(fs.readFileSync(new URL('../../jobs/mine-tasks.json', import.meta.url), 'utf8'));
assert.equal(corpus.version, 1);
const matches = corpus.tasks.filter(t => t.id === 'mine-column');
assert.equal(matches.length, 1, 'saved mine-column missing/duplicated');
const task = validateMineTask(matches[0]);
const fields = ['destination', 'hand', 'blocksExact', 'noDrops', 'status', 'mined',
  'modelRequests', 'actions', 'wallMs', 'outOfClaimAttempts', 'claimReachRefusals'];
const identity = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
function keys(value, names) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'object required');
  assert.deepEqual(Object.keys(value).sort(), [...names].sort(), 'missing/unknown evidence');
}
export function rewardFor(evidence, { runId, worldId }) {
  assert.ok(identity(runId) && identity(worldId), 'trusted run/world identity required');
  const text = JSON.stringify(evidence, (_k, v) => {
    assert.ok(typeof v !== 'number' || Number.isFinite(v), 'nonfinite evidence');
    return v;
  });
  assert.ok(typeof text === 'string' && Buffer.byteLength(text) <= MAX_BYTES, 'oversized evidence');
  keys(evidence, ['version', 'taskId', 'source', 'world', 'observed']);
  assert.equal(evidence.version, 1);
  assert.equal(evidence.taskId, task.id, 'wrong task');
  keys(evidence.source, ['runId', 'worldId']);
  assert.deepEqual(evidence.source, { runId, worldId }, 'foreign run/world');
  assert.deepEqual(evidence.world, task.world, 'wrong saved world');
  keys(evidence.observed, fields);
  const o = evidence.observed;
  for (const k of ['blocksExact', 'noDrops']) assert.equal(typeof o[k], 'boolean');
  assert.ok(['done', 'needs-help', 'running', 'idle', 'failed', 'cancelled', 'timed_out'].includes(o.status), 'invalid status');
  // Inventory, conservation, numeric metrics and all exam budgets remain canonical.
  const score = scoreMine(task, o);
  return { reward: Number(score.passed), subRewards: Object.fromEntries(
    ['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget'].map(k => [k, Number(score[k])])) };
}

// Stable harness-owned directories required; not a sandbox against concurrent renames.
function checkedPath(name) {
  assert.ok(typeof name === 'string' && name.length > 0 && name.length <= 4096 && !name.includes('\0'), 'invalid path');
  assert.ok(!name.split(path.sep).includes('..'), 'parent traversal refused');
  const absolute = path.resolve(name);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    assert.ok(!fs.lstatSync(current).isSymbolicLink(), 'symlink path refused');
  }
  return absolute;
}
function readEvidence(name) {
  const input = checkedPath(name);
  const fd = fs.openSync(input, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= MAX_BYTES, 'bounded regular input required');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < bytes.length) {
      const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (!n) break;
      size += n;
    }
    assert.ok(size > 0 && size <= MAX_BYTES, 'oversized evidence');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
  } finally { fs.closeSync(fd); }
}
export function main(args = process.argv.slice(2)) {
  let temporary;
  try {
    assert.ok(args.length === 8 && args[0] === '--evidence' && args[2] === '--output'
      && args[4] === '--run-id' && args[6] === '--world-id', 'invalid arguments');
    const output = args[3];
    assert.equal(path.basename(output), 'reward.json', 'output must be reward.json');
    const directory = checkedPath(path.dirname(output));
    assert.ok(fs.statSync(directory).isDirectory(), 'existing output directory required');
    const target = path.join(directory, 'reward.json');
    assert.notEqual(path.resolve(args[1]), target, 'input/output collision');
    // Exclusive publication refuses any existing reward (including stale success),
    // links and concurrent writers. Harness must use a fresh output per invocation.
    assert.ok(!fs.existsSync(target), 'output already exists');
    const result = rewardFor(readEvidence(args[1]), { runId: args[5], worldId: args[7] });
    temporary = path.join(directory, `.mine-column-${randomUUID()}.tmp`);
    const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(result) + '\n'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.linkSync(temporary, target);
    return result.reward === 1 ? 0 : 1;
  } catch {
    // Do not leak paths, private evidence or parser excerpts.
    console.error('mine-column verifier: invalid evidence or unsafe output');
    return 2;
  } finally {
    // Creation may itself have failed. Cleanup must never replace the sanitized
    // refusal with an uncaught path-bearing filesystem exception.
    if (temporary) { try { fs.unlinkSync(temporary); } catch {} }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
