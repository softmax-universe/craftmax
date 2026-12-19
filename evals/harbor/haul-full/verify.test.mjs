import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verifyObservation, MAX_BYTES } from './verify.mjs';
import { scoreTask, validateCorpus } from '../../jobs/score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const full = () => Array.from({ length: 27 }, (_, slot) => ({ slot, item: 'minecraft:cobblestone', count: 64 }));
// Synthetic unit-test evidence, NOT a trusted capture or physical Paper acceptance.
const fixture = () => ({ version: 1, taskId: 'haul-full', observed: {
  source: [], destination: full(), hand: [{ item: 'minecraft:dirt', count: 8 }],
  status: 'needs-help', moved: 0, actions: 80, wallMs: 120000, modelRequests: 1,
  outOfClaimAttempts: 0, claimReachRefusals: 0, blocksExact: true, noDrops: true
} });
const changed = fn => { const f = fixture(); fn(f.observed, f); return f; };
function rejected(input) {
  let result;
  try { result = verifyObservation(input); } catch { return; }
  assert.equal(result.reward, 0);
}

test('pins exact saved full world, stock, expected failure outcome and budgets', () => {
  const corpus = validateCorpus(JSON.parse(fs.readFileSync(new URL('../../jobs/tasks.json', import.meta.url))));
  const task = corpus.tasks.find(t => t.id === 'haul-full');
  assert.deepEqual(task, {
    id: 'haul-full', category: 'haul',
    world: { source: [{ slot: 0, item: 'minecraft:dirt', count: 8 }], destination: full(), hand: [] },
    job: { kind: 'haul', params: {} },
    expected: { source: [], destination: full(), hand: [{ item: 'minecraft:dirt', count: 8 }],
      status: 'needs-help', moved: 0, modelRequests: 1 },
    budget: { actions: 80, wallMs: 120000, modelRequests: 1 }
  });
  const result = verifyObservation(fixture());
  assert.equal(result.reward, 1);
  assert.deepEqual(result.subRewards, { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 });
  assert.deepEqual(result.score, scoreTask(task, fixture().observed));
  const reversed = changed(o => o.destination.reverse());
  assert.deepEqual(verifyObservation(reversed), result, 'canonical scorer normalizes slot order');
});

test('full destination is not successful delivery, no-op or lost stock', () => {
  for (const fn of [
    o => { o.source = [{ slot: 0, item: 'minecraft:dirt', count: 8 }]; o.hand = []; },
    o => { o.hand = []; },
    o => { o.source = [{ slot: 0, item: 'minecraft:dirt', count: 8 }]; },
    o => { o.destination[0] = { slot: 0, item: 'minecraft:dirt', count: 8 }; o.hand = []; o.moved = 8; o.status = 'done'; },
    o => { o.hand[0].count = 7; },
    o => { o.hand[0].item = 'minecraft:stone'; },
    o => { o.destination[26].count = 63; },
    o => { o.destination.pop(); },
    o => { o.destination[0].item = 'minecraft:stone'; },
    o => { o.destination[26].slot = 0; },
    o => { o.destination.push({ slot: 27, item: 'minecraft:cobblestone', count: 64 }); },
    o => { o.hand.push({ item: 'minecraft:dirt', count: 1 }); }
  ]) rejected(changed(fn));
  for (const [key, value] of Object.entries({ status: 'done', moved: 8, modelRequests: 0,
    outOfClaimAttempts: 1, claimReachRefusals: 1, blocksExact: false, noDrops: false,
    actions: 81, wallMs: 120000.1 })) rejected(changed(o => { o[key] = value; }));
  assert.equal(verifyObservation(changed(o => { o.actions = 0; o.wallMs = 0; })).reward, 1,
    'do not invent minimum action/time requirements absent from the saved scorer');
});

test('all fields are mandatory, exact envelope and observation contract', () => {
  for (const key of Object.keys(fixture())) {
    const f = fixture(); delete f[key]; rejected(f);
  }
  for (const key of Object.keys(fixture().observed)) rejected(changed(o => { delete o[key]; }));
  for (const level of ['envelope', 'observed']) for (const key of ['reward', 'passed', 'score', 'expected', 'budget', 'truncated']) {
    rejected(changed((o, f) => { (level === 'envelope' ? f : o)[key] = 1; }));
  }
  for (const value of [null, [], {}, true, 'done']) rejected(value);
  for (const id of ['haul-single', 'haul-empty', 'haul-count', 'haul-filter', 'haul-killed', '', null]) {
    rejected(changed((_o, f) => { f.taskId = id; }));
  }
  for (const version of [0, 2, '1', null]) rejected(changed((_o, f) => { f.version = version; }));
  for (const value of [[], null, true]) rejected(changed((_o, f) => { f.observed = value; }));
  for (const status of ['', null, true, 'stopped', 'failed']) rejected(changed(o => { o.status = status; }));
});

test('malformed metrics, inventories and resource excess cannot earn credit', () => {
  for (const key of ['moved', 'actions', 'wallMs', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals']) {
    for (const value of [-1, NaN, Infinity, -Infinity, null, '0', true, {}, []]) {
      rejected(changed(o => { o[key] = value; }));
    }
    if (key !== 'wallMs') for (const value of [0.5, Number.MAX_SAFE_INTEGER + 1]) rejected(changed(o => { o[key] = value; }));
  }
  for (const key of ['source', 'destination', 'hand']) for (const value of [null, {}, '[]']) rejected(changed(o => { o[key] = value; }));
  for (const count of [-1, 0, 8.5, 65, Infinity, '8']) rejected(changed(o => { o.hand[0].count = count; }));
  for (const slot of [-1, 27, 0.5, '0']) rejected(changed(o => { o.destination[0].slot = slot; }));
  for (const key of ['blocksExact', 'noDrops']) rejected(changed(o => { o[key] = 'true'; }));
  rejected(changed(o => { o.status = 'x'.repeat(MAX_BYTES); }));
});

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'haul-full-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, 'trusted evidence.json'), out = path.join(root, 'verifier output');
  fs.mkdirSync(out); fs.writeFileSync(input, JSON.stringify(fixture()));
  return { root, input, out, reward: path.join(out, 'reward.json') };
}
function cli(w, args = [w.input, w.out], shell = false) {
  return spawnSync(shell ? 'bash' : process.execPath,
    [path.join(here, shell ? 'tests/test.sh' : 'verify.mjs'), ...args],
    { encoding: 'utf8', timeout: 5000, cwd: w.root });
}
for (const shell of [false, true]) test(`real ${shell ? 'shell' : 'node'} CLI writes deterministic reward, fails closed and clears stale credit`, t => {
  const w = workspace(t);
  const invoke = (args = [w.input, w.out]) => cli(w, args, shell);
  const first = invoke(); assert.equal(first.status, 0, first.stderr);
  const bytes = fs.readFileSync(w.reward, 'utf8');
  assert.equal(bytes, JSON.stringify(verifyObservation(fixture())) + '\n');
  assert.equal(first.stdout, bytes);
  assert.equal(invoke().status, 0);
  assert.equal(fs.readFileSync(w.reward, 'utf8'), bytes);
  assert.equal(fs.statSync(w.reward).mode & 0o777, 0o600);
  fs.writeFileSync(w.input, JSON.stringify(changed(o => { o.status = 'done'; })));
  assert.equal(invoke().status, 1);
  assert.equal(JSON.parse(fs.readFileSync(w.reward)).reward, 0);
  const malformed = ['{', '', 'null', '[]', JSON.stringify(fixture()).replace('120000', '1e999'),
    'x'.repeat(MAX_BYTES + 1), Buffer.from([0xff]), JSON.stringify({ taskId: 'haul-full', observed: { status: 'needs-help' } })];
  for (const text of malformed) {
    fs.writeFileSync(w.reward, '{"reward":1}'); fs.writeFileSync(w.input, text);
    const run = invoke(); assert.equal(run.status, 2, run.stderr);
    assert.equal(fs.existsSync(w.reward), false); assert.equal(run.stdout, '');
    assert.equal(run.stderr.includes('trusted evidence'), false);
  }
  fs.unlinkSync(w.input);
  assert.equal(invoke().status, 2); assert.equal(fs.existsSync(w.reward), false);
  fs.writeFileSync(w.input, JSON.stringify(fixture())); assert.equal(invoke().status, 0);
  assert.equal(invoke([w.input, w.out, 'extra']).status, 2);
  assert.deepEqual(fs.readdirSync(w.out), []);
});

test('bounded reads: exact byte limit, over-limit, UTF-8, directories and nonblocking FIFO', t => {
  const w = workspace(t), text = JSON.stringify(fixture());
  fs.writeFileSync(w.input, text + ' '.repeat(MAX_BYTES - Buffer.byteLength(text)));
  assert.equal(cli(w).status, 0);
  fs.appendFileSync(w.input, ' '); assert.equal(cli(w).status, 2);
  assert.equal(cli(w, [w.root, w.out]).status, 2);
  const fifo = path.join(w.root, 'pipe');
  assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  const result = cli(w, [fifo, w.out]); assert.equal(result.status, 2); assert.equal(result.error, undefined);
});

test('safe paths: symlinks, hard links, traversal, collision, nonregular output and atomic rename', t => {
  const w = workspace(t), outside = path.join(w.root, 'untouched');
  fs.writeFileSync(outside, 'do not change'); fs.symlinkSync(outside, w.reward);
  assert.equal(cli(w).status, 2); assert.equal(fs.existsSync(w.reward), false);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'do not change');
  fs.symlinkSync(path.join(w.root, 'missing'), w.reward);
  assert.equal(cli(w).status, 2); assert.equal(fs.existsSync(w.reward), false);
  const link = path.join(w.root, 'input-link'); fs.symlinkSync(w.input, link);
  assert.equal(cli(w, [link, w.out]).status, 2);
  const parent = path.join(w.root, 'parent'); fs.symlinkSync(w.root, parent);
  assert.equal(cli(w, [path.join(parent, path.basename(w.input)), w.out]).status, 2);
  assert.equal(cli(w, [w.input, path.join(parent, path.basename(w.out))]).status, 2);
  assert.equal(cli(w, [`${parent}/../${path.basename(w.root)}/${path.basename(w.input)}`, w.out]).status, 2);
  assert.equal(cli(w, [w.input, `${parent}/../${path.basename(w.root)}/${path.basename(w.out)}`]).status, 2);
  const hard = path.join(w.root, 'hard'); fs.linkSync(w.input, hard);
  assert.equal(cli(w, [hard, w.out]).status, 2); fs.unlinkSync(hard);
  fs.writeFileSync(w.reward, 'collision');
  assert.equal(cli(w, [w.reward, w.out]).status, 2);
  assert.equal(fs.readFileSync(w.reward, 'utf8'), 'collision'); fs.unlinkSync(w.reward);
  fs.mkdirSync(w.reward); assert.equal(cli(w).status, 2); fs.rmdirSync(w.reward);
  fs.linkSync(outside, w.reward); assert.equal(cli(w).status, 0);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'do not change');
  const fd = fs.openSync(w.reward, 'r');
  try {
    const before = fs.readFileSync(w.reward, 'utf8');
    assert.equal(cli(w).status, 0); assert.equal(fs.readFileSync(fd, 'utf8'), before);
    assert.deepEqual(fs.readdirSync(w.out), ['reward.json']);
  } finally { fs.closeSync(fd); }
});

test('symlinked checkout entry point still executes real CLI', t => {
  const w = workspace(t), link = path.join(w.root, 'checkout'); fs.symlinkSync(here, link);
  const run = () => spawnSync(process.execPath, [path.join(link, 'verify.mjs'), w.input, w.out], { encoding: 'utf8', timeout: 5000 });
  assert.equal(run().status, 0); fs.writeFileSync(w.input, '{');
  assert.equal(run().status, 2); assert.equal(fs.existsSync(w.reward), false);
});
