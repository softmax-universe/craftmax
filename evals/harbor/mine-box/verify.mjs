#!/usr/bin/env node
// Harness-selected saved world/task evidence; never executes a helper or model.
import assert from 'node:assert/strict';
import { constants, openSync, readSync, closeSync, fstatSync, readFileSync,
  mkdirSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateMineTask, scoreMine } from '../../jobs/mine-score.mjs';

const MAX_BYTES = 65536;
const taskId = 'mine-cube';
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const identity = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const required = ['destination', 'hand', 'blocksExact', 'noDrops', 'status', 'mined',
  'modelRequests', 'actions', 'wallMs', 'outOfClaimAttempts', 'claimReachRefusals'];

function readEvidence(path) {
  // Refuse FIFOs/devices/directories and cap the actual read, not only stat size.
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    assert.ok(stat.isFile() && stat.size <= MAX_BYTES, 'evidence must be a regular file <= 64 KiB');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0, n;
    while (length < bytes.length && (n = readSync(fd, bytes, length, bytes.length - length, null)) > 0) length += n;
    assert.ok(length <= MAX_BYTES, 'evidence exceeds 64 KiB');
    return JSON.parse(bytes.subarray(0, length).toString('utf8'));
  } finally { closeSync(fd); }
}

export function rewardFor(evidence, { runId, worldId }) {
  assert.ok(identity(runId) && identity(worldId), 'trusted run/world identity required');
  assert.ok(object(evidence) && evidence.version === 1 && evidence.taskId === taskId,
    'expected version 1 mine-cube evidence');
  assert.ok(object(evidence.source) && evidence.source.runId === runId && evidence.source.worldId === worldId,
    'foreign run/world evidence');
  const corpus = JSON.parse(readFileSync(new URL('../../jobs/mine-tasks.json', import.meta.url), 'utf8'));
  assert.ok(corpus.version === 1 && Array.isArray(corpus.tasks), 'invalid committed mine corpus');
  const matches = corpus.tasks.filter(t => t.id === taskId);
  assert.equal(matches.length, 1, 'committed mine-cube task missing/duplicated');
  const task = validateMineTask(matches[0]);
  assert.deepEqual(evidence.world, task.world, 'foreign or incomplete task world');
  const observed = evidence.observed;
  assert.ok(object(observed) && required.every(k => Object.hasOwn(observed, k)), 'incomplete observation');
  assert.equal(typeof observed.blocksExact, 'boolean', 'invalid blocksExact');
  assert.equal(typeof observed.noDrops, 'boolean', 'invalid noDrops');
  assert.ok(['done', 'needs-help', 'running', 'idle'].includes(observed.status), 'invalid status');
  // Inventory and numeric validation, budgets, conservation and correctness all
  // belong to the existing scorer. Stored score/passed/reward claims are ignored.
  const score = scoreMine(task, observed);
  return { reward: Number(score.passed), subRewards: Object.fromEntries(
    ['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget'].map(k => [k, Number(score[k])])) };
}

export function verify({ evidencePath, outputPath, runId, worldId }) {
  assert.ok(typeof evidencePath === 'string' && evidencePath.length > 0, 'evidence path required');
  assert.ok(typeof outputPath === 'string' && outputPath.length > 0, 'output path required');
  const reward = rewardFor(readEvidence(evidencePath), { runId, worldId });
  mkdirSync(dirname(outputPath), { recursive: true });
  // Publish complete bytes atomically without replacing an old file or symlink.
  const temporary = `${outputPath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(reward) + '\n', { flag: 'wx', mode: 0o600 });
    linkSync(temporary, outputPath);
  } finally {
    try { unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return reward;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    assert.ok(args.length === 8 && args[0] === '--evidence' && args[2] === '--output'
      && args[4] === '--run-id' && args[6] === '--world-id',
    'Usage: verify.mjs --evidence FILE --output FILE --run-id ID --world-id ID');
    verify({ evidencePath: args[1], outputPath: args[3], runId: args[5], worldId: args[7] });
  } catch (error) {
    console.error(`mine-box verifier: ${error.message}`);
    process.exitCode = 1;
  }
}
