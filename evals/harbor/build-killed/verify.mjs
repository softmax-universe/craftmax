#!/usr/bin/env node
// Offline packaging only: the caller must own the observation producer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID, createHash} from 'node:crypto';
import {validateFaultTask, scoreFault} from '../../jobs/fault-score.mjs';

export const MAX_BYTES = 65536;
const corpus = JSON.parse(fs.readFileSync(new URL('../../jobs/fault-tasks.json', import.meta.url), 'utf8'));
const matches = corpus.tasks.filter(t => t.id === 'build-killed');
assert.equal(matches.length, 1);
const task = validateFaultTask(matches[0]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const binding = Object.freeze({
  kind: 'independent-fault-observation',
  taskSha256: sha(JSON.stringify(task)),
  scorerSha256: sha(fs.readFileSync(new URL('../../jobs/fault-score.mjs', import.meta.url))),
  container: Object.freeze({...task.job.params.source}),
});
const fields = ['source', 'destination', 'blocks', 'hand', 'actions', 'modelRequests',
  'outOfClaimAttempts', 'claimReachRefusals', 'moved', 'rejected', 'wallMs',
  'noDrops', 'blocksExact', 'status', 'killObserved', 'rejectedKind', 'postStopMutations'];

export function verify(evidence) {
  assert.ok(evidence && typeof evidence === 'object' && !Array.isArray(evidence));
  assert.deepEqual(Object.keys(evidence).sort(), ['observation', 'source', 'taskId', 'version']);
  assert.equal(evidence.version, 1);
  assert.equal(evidence.taskId, 'build-killed');
  assert.deepEqual(evidence.source, binding, 'foreign task or observation source');
  const observation = evidence.observation;
  assert.ok(observation && typeof observation === 'object' && !Array.isArray(observation));
  assert.deepEqual(Object.keys(observation).sort(), [...fields].sort());
  const pending = [[observation, 0]];
  while (pending.length) {
    const [v, depth] = pending.pop();
    assert.ok(depth <= 16, 'observation too deep');
    if (typeof v === 'number') assert.ok(Number.isFinite(v), 'nonfinite number');
    if (v && typeof v === 'object') {
      for (const value of Object.values(v)) pending.push([value, depth + 1]);
    }
  }
  for (const key of ['noDrops', 'blocksExact', 'killObserved']) assert.equal(typeof observation[key], 'boolean');
  for (const key of ['status', 'rejectedKind']) {
    assert.ok(typeof observation[key] === 'string' && observation[key].length <= 64);
  }
  assert.ok(Number.isSafeInteger(observation.postStopMutations) && observation.postStopMutations >= 0);
  const exact = (o, keys) => o && typeof o === 'object' && !Array.isArray(o)
    && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
  assert.ok(Array.isArray(observation.blocks) && observation.blocks.length <= 128);
  const cells = new Set();
  for (const b of observation.blocks) {
    assert.ok(exact(b, ['x', 'y', 'z', 'block']) && ['x', 'y', 'z'].every(k => Number.isSafeInteger(b[k]))
      && b.x >= -8 && b.x <= 7 && b.z >= -8 && b.z <= 7 && b.y >= 78 && b.y <= 85
      && typeof b.block === 'string' && /^minecraft:[a-z0-9_]{1,64}$/.test(b.block));
    const cell = `${b.x},${b.y},${b.z}`;
    assert.ok(!cells.has(cell)); cells.add(cell);
  }
  assert.ok(Array.isArray(observation.hand) && observation.hand.length <= 1);
  for (const item of observation.hand) {
    assert.ok(exact(item, ['item', 'count']) && typeof item.item === 'string'
      && /^minecraft:[a-z0-9_]{1,64}$/.test(item.item)
      && Number.isSafeInteger(item.count) && item.count >= 1 && item.count <= 64);
  }
  const score = scoreFault(task, observation);
  // The canonical scorer sees final state; independent interval coverage also
  // fences mutations followed by restoration after Stop.
  score.correct &&= observation.postStopMutations === 0;
  score.passed &&= score.correct;
  return {reward: score.passed ? 1 : 0, subRewards: {
    correct: Number(score.correct), conserved: Number(score.conserved),
    zeroOutOfClaim: Number(score.zeroOutOfClaim), withinBudget: Number(score.withinBudget),
  }};
}

// Refuse symlinks in every existing path component, not only the leaf.
function safePath(value) {
  assert.ok(typeof value === 'string' && value.length > 0 && !value.split(path.sep).includes('..'), 'invalid path');
  const absolute = path.resolve(value);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { assert.ok(!fs.lstatSync(current).isSymbolicLink(), 'symlink path refused'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return absolute;
}

function readObservation(filename) {
  const fd = fs.openSync(safePath(filename), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.size <= MAX_BYTES, 'invalid observation file');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const n = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (n === 0) break;
      length += n;
    }
    assert.ok(length <= MAX_BYTES, 'observation too large');
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, length)));
  } finally { fs.closeSync(fd); }
}

export function main(args) {
  let rewardPath;
  let temporary;
  let lockPath;
  let lockFd;
  try {
    // Acquire exclusive output ownership, then invalidate the previous result.
    if (args[1] === '--reward-dir' && args[2]) {
      const directory = safePath(args[2]);
      fs.mkdirSync(directory, {recursive: true});
      lockPath = path.join(directory, '.build-killed.lock');
      lockFd = fs.openSync(lockPath, 'wx', 0o600);
      rewardPath = path.join(directory, 'reward.json');
      try {
        const stat = fs.lstatSync(rewardPath);
        assert.ok(stat.isFile() || stat.isSymbolicLink(), 'invalid reward file');
        fs.unlinkSync(rewardPath);
        assert.ok(!stat.isSymbolicLink(), 'reward symlink refused');
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    assert.ok(args.length === 1 || (args.length === 3 && args[1] === '--reward-dir'), 'invalid arguments');
    if (rewardPath) {
      const input = path.resolve(args[0]);
      const directory = path.dirname(rewardPath);
      assert.ok(input !== directory && !input.startsWith(directory + path.sep), 'observation must be outside reward directory');
    }
    const result = verify(readObservation(args[0]));
    const serialized = JSON.stringify(result) + '\n';
    if (rewardPath) {
      temporary = path.join(path.dirname(rewardPath), `.reward-${randomUUID()}.tmp`);
      fs.writeFileSync(temporary, serialized, {flag: 'wx', mode: 0o600});
      fs.renameSync(temporary, rewardPath);
      temporary = undefined;
    }
    process.stdout.write(serialized);
    return 0; // Valid negative observations yield reward 0, not a parser error.
  } catch {
    if (temporary) fs.rmSync(temporary, {force: true});
    process.stderr.write('build-killed verifier rejected input or output path\n');
    return 1;
  } finally {
    if (lockFd !== undefined) { fs.closeSync(lockFd); fs.unlinkSync(lockPath); }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
