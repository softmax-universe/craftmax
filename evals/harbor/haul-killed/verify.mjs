// Local trusted-observation wrapper; not a Minecraft capture or provenance verifier.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateFaultTask, scoreFault } from '../../jobs/fault-score.mjs';

export const MAX_BYTES = 65536;
const corpus = JSON.parse(fs.readFileSync(new URL('../../jobs/fault-tasks.json', import.meta.url), 'utf8'));
const task = validateFaultTask(corpus.tasks.find(t => t.id === 'haul-killed'));
assert.deepEqual(task.budget, { actions: 40, wallMs: 30000, modelRequests: 0 });
const fields = ['source', 'destination', 'blocks', 'hand', 'actions', 'wallMs',
  'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'moved', 'rejected',
  'noDrops', 'blocksExact', 'status', 'killObserved', 'rejectedKind'];
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o);
function exactKeys(o, required, optional = []) {
  assert.ok(object(o) && required.every(k => Object.hasOwn(o, k)) &&
    Object.keys(o).every(k => required.includes(k) || optional.includes(k)), 'incomplete or unknown fields');
}

// Bound both parsed JSON and direct module callers before invoking the shared scorer.
function bounded(value) {
  let nodes = 0;
  const seen = new Set();
  function visit(v, depth) {
    assert.ok(++nodes <= 2048 && depth <= 16, 'input structure too large');
    if (typeof v === 'number') assert.ok(Number.isFinite(v), 'nonfinite number');
    else if (typeof v === 'string') assert.ok(v.length <= 256, 'string too long');
    else if (v !== null && typeof v === 'object') {
      assert.ok(!seen.has(v), 'cyclic or aliased input');
      seen.add(v);
      assert.ok(Object.getPrototypeOf(v) === (Array.isArray(v) ? Array.prototype : Object.prototype), 'not plain data');
      const keys = Object.keys(v);
      assert.ok(keys.length <= 64 && (!Array.isArray(v) || v.length <= 64), 'collection too large');
      for (const k of keys) {
        assert.ok(k.length <= 64, 'key too long');
        const d = Object.getOwnPropertyDescriptor(v, k);
        assert.ok(d && Object.hasOwn(d, 'value'), 'accessor input');
        visit(d.value, depth + 1);
      }
      if (Array.isArray(v)) assert.equal(keys.length, v.length, 'sparse array');
    } else assert.ok(v === null || typeof v === 'boolean', 'not JSON data');
  }
  visit(value, 0);
}

export function verify(input) {
  bounded(input);
  assert.ok(Buffer.byteLength(JSON.stringify(input)) <= MAX_BYTES, 'input too large');
  exactKeys(input, ['taskId', 'observation'], ['reward', 'subRewards']);
  assert.equal(input.taskId, task.id, 'wrong task');
  const o = input.observation;
  exactKeys(o, fields);
  for (const k of ['source', 'destination', 'hand', 'blocks']) assert.ok(Array.isArray(o[k]), `missing ${k}`);
  for (const k of ['noDrops', 'blocksExact', 'killObserved']) assert.equal(typeof o[k], 'boolean');
  assert.equal(typeof o.status, 'string');
  assert.equal(typeof o.rejectedKind, 'string');
  const score = scoreFault(task, o);
  return { reward: Number(score.passed), subRewards: {
    correct: Number(score.correct), conserved: Number(score.conserved),
    zeroOutOfClaim: Number(score.zeroOutOfClaim), withinBudget: Number(score.withinBudget),
  } };
}

export function parseObservation(bytes) {
  assert.ok((Buffer.isBuffer(bytes) || typeof bytes === 'string') && Buffer.byteLength(bytes) <= MAX_BYTES, 'input too large');
  const text = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return JSON.parse(text);
}

function readObservation(filename) {
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.size <= MAX_BYTES, 'input must be a bounded regular file');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let n = 0, count;
    while (n <= MAX_BYTES && (count = fs.readSync(fd, bytes, n, bytes.length - n, null)) > 0) n += count;
    assert.ok(n <= MAX_BYTES, 'input grew too large');
    return parseObservation(bytes.subarray(0, n));
  } finally { fs.closeSync(fd); }
}

// Output directories are local, trusted and exclusively owned by the harness.
// Reject symlink components, including existing reward files, before any writes.
function outputDirectory(directory) {
  assert.ok(!directory.split(path.sep).includes('..'), 'output traversal refused');
  const absolute = path.resolve(directory);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { fs.mkdirSync(current); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    assert.ok(fs.lstatSync(current).isDirectory() && !fs.lstatSync(current).isSymbolicLink(), 'unsafe output directory');
  }
  const reward = path.join(absolute, 'reward.json');
  try { assert.ok(fs.lstatSync(reward).isFile() && !fs.lstatSync(reward).isSymbolicLink(), 'unsafe reward path'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  return reward;
}
function publish(filename, value) {
  const temp = path.join(path.dirname(filename), `.reward-${randomUUID()}.tmp`);
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try { fs.writeFileSync(fd, `${JSON.stringify(value)}\n`); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temp, filename);
  } finally { try { fs.unlinkSync(temp); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}

export function runCLI(args) {
  // Clear a previous success even for missing/extra input arguments.
  const reward = outputDirectory(args[1] || '/logs/verifier');
  publish(reward, { reward: 0, subRewards: {}, error: 'invalid_evidence' });
  assert.ok(args.length >= 1 && args.length <= 2, 'usage: verify.mjs OBSERVATION.json [OUTPUT_DIRECTORY]');
  const result = verify(readObservation(args[0]));
  publish(reward, result);
  return result;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { runCLI(process.argv.slice(2)); }
  catch { console.error('haul-killed verifier: invalid evidence or unsafe output path'); process.exitCode = 1; }
}
