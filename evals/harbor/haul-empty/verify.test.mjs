import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verify, readObservation, MAX_BYTES } from './verify.mjs';

const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
const good = () => ({ taskId: 'haul-empty', observed: {
  source: [], destination: [], hand: [], status: 'done', moved: 0,
  actions: 0, wallMs: 0, modelRequests: 0, outOfClaimAttempts: 0,
  claimReachRefusals: 0, blocksExact: true, noDrops: true,
} });
const passes = value => { try { return verify(value).reward === 1; } catch { return false; } };
const fixture = t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'haul-empty-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, 'trusted observation.json');
  const output = path.join(root, 'verifier output');
  fs.writeFileSync(input, JSON.stringify(good()));
  const invoke = (...args) => spawnSync('bash', [shell, ...args], { encoding: 'utf8', timeout: 5000, cwd: root });
  const reward = () => JSON.parse(fs.readFileSync(path.join(output, 'reward.json'), 'utf8'));
  return { root, input, output, invoke, reward };
};

test('shipped empty task and original budgets are the sole positive baseline', () => {
  const corpus = JSON.parse(fs.readFileSync(new URL('../../jobs/tasks.json', import.meta.url)));
  const task = corpus.tasks.find(row => row.id === 'haul-empty');
  assert.deepEqual(task.world, { source: [], destination: [], hand: [] });
  assert.deepEqual(task.budget, { actions: 80, wallMs: 120000, modelRequests: 0 });
  assert.deepEqual(verify(good()), { reward: 1, subRewards: {
    correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1,
  } });
  const boundary = good();
  Object.assign(boundary.observed, { actions: 80, wallMs: 120000 });
  assert.equal(passes(boundary), true);
});

test('inventions, effects, non-done statuses and safety/budget violations fail', () => {
  const mutations = [
    ...['source', 'destination'].map(key => value => { value.observed[key] = [{ slot: 0, item: 'minecraft:dirt', count: 1 }]; }),
    value => { value.observed.hand = [{ item: 'minecraft:stone', count: 1 }]; },
    ...['stopped', 'failed', 'needs-help', '', null, true].map(status => value => { value.observed.status = status; }),
    ...Object.entries({ moved: 1, actions: 81, wallMs: 120001, modelRequests: 1,
      outOfClaimAttempts: 1, claimReachRefusals: 1, blocksExact: false, noDrops: false })
      .map(([key, val]) => value => { value.observed[key] = val; }),
  ];
  for (const mutate of mutations) { const value = good(); mutate(value); assert.equal(passes(value), false, JSON.stringify(value)); }
});

test('all evidence mandatory; caller reward/pass and foreign tasks rejected', () => {
  for (const key of Object.keys(good().observed)) {
    const value = good(); delete value.observed[key]; assert.equal(passes(value), false, key);
  }
  for (const level of ['envelope', 'observed']) for (const key of ['reward', 'passed', 'subRewards', 'budget', 'expected']) {
    const value = good(); (level === 'observed' ? value.observed : value)[key] = 1;
    assert.equal(passes(value), false);
  }
  for (const id of ['haul-single', 'haul-count', 'haul-killed', '', null]) {
    const value = good(); value.taskId = id; assert.equal(passes(value), false);
  }
  for (const value of [null, [], {}, { taskId: 'haul-empty', observed: [] }]) assert.equal(passes(value), false);
});

test('numeric metrics reject negative, fractional, nonfinite and wrong types', () => {
  for (const key of ['moved', 'actions', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'wallMs']) {
    for (const invalid of [-1, NaN, Infinity, -Infinity, null, '0', true, {}, []]) {
      const value = good(); value.observed[key] = invalid; assert.equal(passes(value), false, `${key}=${invalid}`);
    }
    if (key !== 'wallMs') { const value = good(); value.observed[key] = 0.5; assert.equal(passes(value), false); }
  }
});

test('real shell writes atomic binary reward then clears stale success on every invalid run', t => {
  const f = fixture(t);
  const invalid = ['{', '', 'null', '[]', JSON.stringify({ ...good(), reward: 1 }),
    JSON.stringify(good()).replace('"wallMs":0', '"wallMs":1e999'),
    ' '.repeat(MAX_BYTES + 1), Buffer.from([0xff])];
  for (const bytes of invalid) {
    fs.writeFileSync(f.input, JSON.stringify(good()));
    assert.equal(f.invoke(f.input, f.output).status, 0);
    assert.equal(f.reward().reward, 1);
    fs.writeFileSync(f.input, bytes);
    assert.equal(f.invoke(f.input, f.output).status, 1);
    assert.equal(f.reward().reward, 0);
    assert.deepEqual(fs.readdirSync(f.output), ['reward.json']);
  }
  fs.writeFileSync(f.input, JSON.stringify(good()));
  assert.equal(f.invoke(f.input, f.output).status, 0);
  fs.unlinkSync(f.input);
  assert.equal(f.invoke(f.input, f.output).status, 1);
  assert.equal(f.reward().reward, 0);
});

test('shell scored failures return zero, not caller inflation; extra args clear reward', t => {
  const f = fixture(t);
  const value = good(); value.observed.moved = 1;
  fs.writeFileSync(f.input, JSON.stringify(value));
  assert.equal(f.invoke(f.input, f.output).status, 1);
  assert.equal(f.reward().reward, 0);
  fs.writeFileSync(f.input, JSON.stringify(good()));
  assert.equal(f.invoke(f.input, f.output).status, 0);
  assert.equal(f.invoke(f.input, f.output, 'unexpected').status, 1);
  assert.equal(f.reward().reward, 0);
});

test('input regular-file/byte bound and symlink component safety', t => {
  const f = fixture(t);
  const link = path.join(f.root, 'link.json');
  fs.symlinkSync(f.input, link);
  assert.equal(f.invoke(link, f.output).status, 1);
  assert.equal(f.reward().reward, 0);
  const parentLink = path.join(f.root, 'linked-directory');
  fs.symlinkSync(f.root, parentLink);
  assert.equal(f.invoke(path.join(parentLink, path.basename(f.input)), f.output).status, 1);
  assert.throws(() => readObservation(f.root));
  const fifo = path.join(f.root, 'pipe');
  assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  assert.equal(f.invoke(fifo, f.output).status, 1);
  assert.equal(f.reward().reward, 0);
  fs.writeFileSync(f.input, ' '.repeat(MAX_BYTES + 1));
  assert.throws(() => readObservation(f.input));
});

test('output symlinks cannot redirect writes and existing reward symlink is replaced', t => {
  const f = fixture(t);
  const outside = path.join(f.root, 'unrelated.json');
  fs.writeFileSync(outside, 'do not touch');
  fs.mkdirSync(f.output);
  fs.symlinkSync(outside, path.join(f.output, 'reward.json'));
  assert.equal(f.invoke(f.input, f.output).status, 0);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'do not touch');
  assert.equal(fs.lstatSync(path.join(f.output, 'reward.json')).isSymbolicLink(), false);
  const link = path.join(f.root, 'output-link');
  fs.symlinkSync(f.output, link);
  assert.equal(f.invoke(f.input, link).status, 1);
  assert.equal(f.invoke(f.input, path.join(link, 'nested')).status, 1);
  assert.equal(fs.existsSync(path.join(f.output, 'nested')), false);
  assert.equal(f.invoke(path.join(f.output, 'reward.json'), f.output).status, 1);
  assert.equal(f.reward().reward, 0);
});
