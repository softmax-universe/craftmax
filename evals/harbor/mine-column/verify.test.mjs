import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rewardFor, MAX_BYTES, main } from './verify.mjs';
import { validateMineTask, scoreMine } from '../../jobs/mine-score.mjs';

const trusted = { runId: 'offline-test-run', worldId: 'offline-test-world' };
const task = JSON.parse(fs.readFileSync(new URL('../../jobs/mine-tasks.json', import.meta.url))).tasks.find(t => t.id === 'mine-column');
const good = () => ({ version: 1, taskId: 'mine-column', source: { ...trusted }, world: structuredClone(task.world), observed: {
  destination: [{ slot: 0, item: 'minecraft:dirt', count: 3 }], hand: [],
  blocksExact: true, noDrops: true, status: 'done', mined: 3, modelRequests: 0,
  actions: 700, wallMs: 120000, outOfClaimAttempts: 0, claimReachRefusals: 0
} });
const cli = fileURLToPath(new URL('./verify.mjs', import.meta.url));
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mine-column-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'evidence.json');
  const output = path.join(dir, 'out'); fs.mkdirSync(output);
  fs.writeFileSync(input, JSON.stringify(good()));
  return { dir, input, output, reward: path.join(output, 'reward.json') };
}
function run(f, extra = {}) {
  return spawnSync(process.execPath, [cli, '--evidence', f.input, '--output', f.reward,
    '--run-id', trusted.runId, '--world-id', trusted.worldId], { encoding: 'utf8', timeout: 5000, ...extra });
}
test('pins exact saved world, stock, job, expectations and all budgets', () => {
  assert.deepEqual(validateMineTask(task), {
    id: 'mine-column', category: 'mine', world: { box: { min: { x: 0, y: 78, z: 0 }, max: { x: 0, y: 80, z: 0 } } },
    job: { kind: 'mine' }, expected: { destination: [{ slot: 0, item: 'minecraft:dirt', count: 3 }], hand: [], status: 'done', mined: 3, modelRequests: 0 },
    budget: { actions: 700, wallMs: 120000, modelRequests: 0 }
  });
});
test('canonical binary reward and deterministic shared subRewards', () => {
  const result = rewardFor(good(), trusted);
  assert.equal(scoreMine(task, good().observed).passed, true);
  assert.deepEqual(result, { reward: 1, subRewards: { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 } });
  assert.equal(JSON.stringify(rewardFor(good(), trusted)), JSON.stringify(result));
});
test('failure, no-op, conservation, claims and budget controls never pass', () => {
  for (const patch of [
    { destination: [], mined: 0, status: 'idle', actions: 0, wallMs: 0, blocksExact: false },
    { destination: [] }, { destination: [{ slot: 0, item: 'minecraft:dirt', count: 2 }] },
    { hand: [{ item: 'minecraft:dirt', count: 1 }] }, { mined: 2 },
    { blocksExact: false }, { noDrops: false }, { status: 'needs-help' }, { status: 'running' },
    { status: 'failed' }, { status: 'cancelled' }, { status: 'timed_out' },
    { modelRequests: 1 }, { actions: 701 }, { wallMs: 120000.01 }, { outOfClaimAttempts: 1 }, { claimReachRefusals: 1 }
  ]) {
    const e = good(); Object.assign(e.observed, patch);
    const canonical = scoreMine(task, e.observed);
    assert.equal(rewardFor(e, trusted).reward, Number(canonical.passed));
    assert.equal(canonical.passed, false, JSON.stringify(patch));
  }
});
test('rejects wrong task/world/run, incomplete or unknown evidence', () => {
  for (const change of [e => e.taskId = 'mine-single', e => e.version = 2,
    e => e.source.runId = 'other', e => e.source.worldId = 'other',
    e => e.world.box.max.y = 79, e => e.source.extra = true,
    e => e.reward = 1, e => e.observed.passed = true, e => e.observed.status = 'invented',
    e => e.observed.noDrops = 'true', e => e.observed.blocksExact = 1]) {
    const e = good(); change(e); assert.throws(() => rewardFor(e, trusted));
  }
  for (const k of Object.keys(good())) {
    const e = good(); delete e[k]; assert.throws(() => rewardFor(e, trusted), k);
  }
  for (const k of Object.keys(good().observed)) {
    const e = good(); delete e.observed[k]; assert.throws(() => rewardFor(e, trusted), k);
  }
  assert.throws(() => rewardFor(good(), { ...trusted, runId: '' }));
});
test('rejects malformed inventories, nonfinite/negative/fractional numeric evidence and resource excess', () => {
  for (const k of ['mined', 'actions', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'wallMs']) {
    for (const v of [NaN, Infinity, -Infinity, -1, null, '0', ...(k === 'wallMs' ? [] : [0.5, Number.MAX_SAFE_INTEGER + 1])]) {
      const e = good(); e.observed[k] = v; assert.throws(() => rewardFor(e, trusted), `${k}=${v}`);
    }
  }
  for (const destination of [null, {}, [{ slot: 0, item: 'minecraft:stone', count: 3 }],
    [{ slot: 0, item: 'minecraft:dirt', count: 0 }],
    [{ slot: 0, item: 'minecraft:dirt', count: 3 }, { slot: 0, item: 'minecraft:dirt', count: 3 }]]) {
    const e = good(); e.observed.destination = destination; assert.throws(() => rewardFor(e, trusted));
  }
  const e = good(); e.extra = 'x'.repeat(MAX_BYTES); assert.throws(() => rewardFor(e, trusted));
});
test('real CLI success, deterministic bytes, legitimate failure and fresh output policy', t => {
  const f = fixture(t); const result = run(f);
  assert.equal(result.status, 0, result.stderr);
  const bytes = fs.readFileSync(f.reward, 'utf8');
  assert.equal(bytes, JSON.stringify(rewardFor(good(), trusted)) + '\n');
  assert.equal(run(f).status, 2); // Exclusive publication cannot overwrite old success.
  assert.equal(fs.readFileSync(f.reward, 'utf8'), bytes);
  fs.unlinkSync(f.reward);
  const e = good(); e.observed.blocksExact = false; fs.writeFileSync(f.input, JSON.stringify(e));
  assert.equal(run(f).status, 1);
  assert.equal(JSON.parse(fs.readFileSync(f.reward)).reward, 0);
});
test('real CLI malformed, truncated, overflow, invalid UTF-8 and oversized files fail closed', t => {
  const f = fixture(t);
  for (const text of ['', '{', JSON.stringify(good()).slice(0, -1), 'null', '[]',
    JSON.stringify(good()).replace('120000', '1e999'), Buffer.from([0xff]), ' '.repeat(MAX_BYTES + 1)]) {
    fs.writeFileSync(f.input, text);
    const result = run(f);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(fs.existsSync(f.reward), false);
    assert.equal(result.stderr, 'mine-column verifier: invalid evidence or unsafe output\n');
  }
  fs.unlinkSync(f.input); assert.equal(run(f).status, 2);
});
test('bounded reads refuse directories, FIFO, symlinks and hardlinks', t => {
  const f = fixture(t);
  fs.unlinkSync(f.input); fs.mkdirSync(f.input); assert.equal(run(f).status, 2); fs.rmdirSync(f.input);
  assert.equal(spawnSync('mkfifo', [f.input]).status, 0); assert.equal(run(f).status, 2); fs.unlinkSync(f.input);
  const external = path.join(f.dir, 'external'); fs.writeFileSync(external, JSON.stringify(good()));
  fs.symlinkSync(external, f.input); assert.equal(run(f).status, 2); fs.unlinkSync(f.input);
  fs.linkSync(external, f.input); assert.equal(run(f).status, 2); fs.unlinkSync(f.input);
  fs.symlinkSync(f.output, path.join(f.dir, 'linked-dir'));
  const throughLink = { ...f, input: path.join(f.dir, 'linked-dir', 'evidence.json') };
  fs.writeFileSync(path.join(f.output, 'evidence.json'), JSON.stringify(good()));
  assert.equal(run(throughLink).status, 2);
});
test('publication creation failure remains a sanitized refusal', t => {
  const f = fixture(t);
  const original = fs.openSync;
  const diagnostic = console.error;
  const messages = [];
  fs.openSync = (name, ...args) => {
    if (String(name).includes('.mine-column-')) throw Object.assign(new Error('private path'), { code: 'ENOSPC' });
    return original(name, ...args);
  };
  console.error = value => messages.push(value);
  try {
    assert.equal(main(['--evidence', f.input, '--output', f.reward,
      '--run-id', trusted.runId, '--world-id', trusted.worldId]), 2);
  } finally { fs.openSync = original; console.error = diagnostic; }
  assert.deepEqual(messages, ['mine-column verifier: invalid evidence or unsafe output']);
  assert.equal(fs.existsSync(f.reward), false);
});
test('safe output: rejects symlinks, hardlinks, directories, traversal, collisions and bad args', t => {
  const f = fixture(t); const sentinel = path.join(f.dir, 'sentinel'); fs.writeFileSync(sentinel, 'untouched');
  for (const setup of [() => fs.symlinkSync(sentinel, f.reward), () => fs.symlinkSync(path.join(f.dir, 'missing'), f.reward),
    () => fs.linkSync(sentinel, f.reward), () => fs.mkdirSync(f.reward)]) {
    setup(); assert.equal(run(f).status, 2); assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched');
    fs.rmSync(f.reward, { recursive: true, force: true });
  }
  const link = path.join(f.dir, 'linked'); fs.symlinkSync(f.output, link);
  assert.equal(run({ ...f, reward: path.join(link, 'reward.json') }).status, 2);
  assert.equal(run({ ...f, reward: `${f.output}/../out/reward.json` }).status, 2);
  assert.equal(run({ ...f, input: f.reward }).status, 2);
  assert.equal(run({ ...f, reward: path.join(f.output, 'other.json') }).status, 2);
  assert.equal(spawnSync(process.execPath, [cli], { encoding: 'utf8' }).status, 2);
  assert.equal(fs.existsSync(f.reward), false);
});
