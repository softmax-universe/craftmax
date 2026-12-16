import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verify, parseObservation, MAX_BYTES } from './verify.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const slot = count => ({ slot: 0, item: 'minecraft:dirt', count });
function positive() {
  return { taskId: 'haul-killed', observation: {
    source: [slot(2)], destination: [], hand: [], blocks: [],
    actions: 40, wallMs: 30000, modelRequests: 0,
    outOfClaimAttempts: 0, claimReachRefusals: 0, moved: 0, rejected: 1,
    noDrops: true, blocksExact: true, status: 'stopped', killObserved: true,
    rejectedKind: 'mc.take',
  } };
}
function rejected(value) {
  let result;
  try { result = verify(value); }
  catch (e) { if (e.code === 'ERR_ASSERTION') return; throw e; }
  assert.equal(result.reward, 0);
}

test('saved fault scorer: exact original budgets, stopped, zero movement', () => {
  assert.deepEqual(verify(positive()), { reward: 1, subRewards: {
    correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1,
  } });
  const input = positive(); input.reward = 0; input.subRewards = { correct: 0 };
  assert.equal(verify(input).reward, 1);
  input.observation.status = 'success'; input.reward = 1;
  assert.equal(verify(input).reward, 0);
});

test('fake success, unknown Stop, missing evidence and mutations never pass', () => {
  const mutations = [
    o => { o.status = 'done'; }, o => { o.status = 'unknown'; },
    o => { o.killObserved = false; }, o => { o.moved = 1; },
    o => { o.source = [slot(1)]; o.destination = [slot(1)]; },
    o => { o.source = []; }, o => { o.destination = [slot(2)]; },
    o => { o.hand = [slot(1)]; },
    o => { o.blocks = [{ x: 2, y: 78, z: 0, block: 'minecraft:dirt' }]; },
    o => { o.noDrops = false; }, o => { o.blocksExact = false; },
    o => { o.outOfClaimAttempts = 1; }, o => { o.claimReachRefusals = 1; },
    o => { o.actions = 41; }, o => { o.wallMs = 30000.01; },
    o => { o.modelRequests = 1; }, o => { o.rejected = 0; },
    o => { o.rejectedKind = 'mc.dig'; }, o => { o.truncated = true; },
  ];
  for (const mutate of mutations) { const v = positive(); mutate(v.observation); rejected(v); }
  for (const key of Object.keys(positive().observation)) {
    const v = positive(); delete v.observation[key]; assert.throws(() => verify(v), key);
  }
  const v = positive(); v.taskId = 'mine-killed'; assert.throws(() => verify(v));
});

test('bounded malformed, nonfinite and partial JSON/module inputs', () => {
  for (const text of ['', '{', '{"taskId":', 'NaN', 'Infinity']) assert.throws(() => parseObservation(text));
  assert.throws(() => parseObservation(' '.repeat(MAX_BYTES + 1)));
  assert.throws(() => parseObservation(Buffer.from([0xff])));
  for (const number of [NaN, Infinity, -Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const v = positive(); v.observation.actions = number; assert.throws(() => verify(v));
  }
  for (const number of [NaN, Infinity, -1]) {
    const v = positive(); v.observation.wallMs = number; assert.throws(() => verify(v));
  }
  const v = positive(); v.observation.source = Array(65).fill(null); assert.throws(() => verify(v));
  const cyclic = positive(); cyclic.reward = cyclic; assert.throws(() => verify(cyclic));
  const sparse = positive(); sparse.observation.hand = Array(1); assert.throws(() => verify(sparse));
  const getter = positive(); Object.defineProperty(getter, 'reward', { enumerable: true, get() { throw Error('getter ran'); } });
  assert.throws(() => verify(getter), /accessor/);
  const overflow = positive(); overflow.observation.wallMs = 1e309; assert.throws(() => verify(overflow));
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haul killed '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'trusted observation.json');
  const output = path.join(dir, 'verifier output');
  fs.writeFileSync(input, JSON.stringify(positive()));
  const run = (...args) => spawnSync('bash', [path.join(here, 'tests/test.sh'), ...args], {
    cwd: dir, encoding: 'utf8', timeout: 5000,
  });
  const reward = () => JSON.parse(fs.readFileSync(path.join(output, 'reward.json'), 'utf8'));
  return { dir, input, output, run, reward };
}

test('real shell path with spaces publishes atomically and clears success after invalid input', t => {
  const f = fixture(t);
  for (const bad of ['{', JSON.stringify({ reward: 1 }), ' '.repeat(MAX_BYTES + 1),
    JSON.stringify(positive()).replace('30000', '1e309')]) {
    fs.writeFileSync(f.input, JSON.stringify(positive()));
    assert.equal(f.run(f.input, f.output).status, 0);
    assert.equal(f.reward().reward, 1);
    fs.writeFileSync(f.input, bad);
    assert.notEqual(f.run(f.input, f.output).status, 0);
    assert.equal(f.reward().reward, 0);
    assert.deepEqual(fs.readdirSync(f.output), ['reward.json']);
  }
  fs.writeFileSync(f.input, JSON.stringify(positive()));
  assert.equal(f.run(f.input, f.output).status, 0);
  assert.notEqual(f.run(path.join(f.dir, 'missing.json'), f.output).status, 0);
  assert.equal(f.reward().reward, 0);
  assert.equal(f.run(f.input, f.output).status, 0);
  assert.notEqual(f.run(f.input, f.output, 'extra').status, 0);
  assert.equal(f.reward().reward, 0);
  const wrong = positive(); wrong.observation.moved = 1; wrong.reward = 1;
  fs.writeFileSync(f.input, JSON.stringify(wrong));
  assert.equal(f.run(f.input, f.output).status, 0);
  assert.equal(f.reward().reward, 0);
});

test('input symlink, directory, FIFO and output path/symlink safety', t => {
  const f = fixture(t);
  assert.equal(f.run(f.input, f.output).status, 0);
  const link = path.join(f.dir, 'input link.json'); fs.symlinkSync(f.input, link);
  assert.notEqual(f.run(link, f.output).status, 0); assert.equal(f.reward().reward, 0);
  assert.notEqual(f.run(f.dir, f.output).status, 0); assert.equal(f.reward().reward, 0);
  const fifo = path.join(f.dir, 'fifo'); assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  assert.notEqual(f.run(fifo, f.output).status, 0); assert.equal(f.reward().reward, 0);
  const target = path.join(f.dir, 'untouched'); fs.mkdirSync(target);
  const sentinel = path.join(target, 'reward.json'); fs.writeFileSync(sentinel, 'sentinel');
  const outlink = path.join(f.dir, 'output link'); fs.symlinkSync(target, outlink);
  assert.notEqual(f.run(f.input, outlink).status, 0);
  assert.notEqual(f.run(f.input, path.join(outlink, 'nested')).status, 0);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'sentinel');
  fs.unlinkSync(path.join(f.output, 'reward.json'));
  fs.symlinkSync(sentinel, path.join(f.output, 'reward.json'));
  assert.notEqual(f.run(f.input, f.output).status, 0);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'sentinel');
  assert.notEqual(f.run(f.input, f.input).status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(f.input, 'utf8')), positive());
});

test('aliased checkout executes shell and node entrypoints, including failed-after-positive', t => {
  const f = fixture(t);
  const alias = path.join(f.dir, 'checkout alias');
  fs.symlinkSync(here, alias);
  for (const [command, script] of [['bash', 'tests/test.sh'], ['node', 'verify.mjs']]) {
    const run = () => spawnSync(command, [path.join(alias, script), f.input, f.output], {
      encoding: 'utf8', timeout: 5000,
    });
    fs.writeFileSync(f.input, JSON.stringify(positive()));
    assert.equal(run().status, 0); assert.equal(f.reward().reward, 1);
    fs.writeFileSync(f.input, '{');
    assert.equal(run().status, 1); assert.equal(f.reward().reward, 0);
    fs.writeFileSync(f.input, JSON.stringify(positive()));
    assert.equal(run().status, 0); assert.equal(f.reward().reward, 1);
  }
});

test('symlink/.. output traversal is refused before normalization without changing either location', t => {
  const f = fixture(t);
  const storage = path.join(f.dir, 'storage');
  fs.mkdirSync(path.join(storage, 'child'), { recursive: true });
  fs.symlinkSync(path.join(storage, 'child'), path.join(f.dir, 'link'));
  const wrong = path.join(f.dir, 'reward.json');
  const intended = path.join(storage, 'reward.json');
  fs.writeFileSync(wrong, 'wrong location sentinel');
  fs.writeFileSync(intended, 'intended location sentinel');
  // Preserve the raw link/.. string; path.join would erase the case under test.
  const unsafe = f.dir + '/link/..';
  for (const input of [JSON.stringify(positive()), '{']) {
    fs.writeFileSync(f.input, input);
    assert.equal(f.run(f.input, unsafe).status, 1);
    assert.equal(fs.readFileSync(wrong, 'utf8'), 'wrong location sentinel');
    assert.equal(fs.readFileSync(intended, 'utf8'), 'intended location sentinel');
  }
});
