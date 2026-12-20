import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { MAX_BYTES, SOURCE_SHA256, verifyObservation } from './test/verify.mjs';
import { scoreTask } from '../../jobs/score.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const task = JSON.parse(fs.readFileSync(new URL('../../jobs/tasks.json', import.meta.url))).tasks.find(t => t.id === 'haul-filter');
function fixture() {
  return { version: 1, taskId: 'haul-filter', sourceSha256: SOURCE_SHA256, observed: {
    source: [{slot: 0, item: 'minecraft:dirt', count: 12}],
    destination: [{slot: 0, item: 'minecraft:stone', count: 9}], hand: [],
    status: 'done', moved: 9, actions: 80, wallMs: 120000, modelRequests: 0,
    outOfClaimAttempts: 0, claimReachRefusals: 0, blocksExact: true, noDrops: true
  }};
}
function workspace(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'haul-filter-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const input = path.join(root, 'evidence.json'), out = path.join(root, 'out');
  fs.mkdirSync(out);
  return { root, input, out, reward: path.join(out, 'reward.json') };
}
function run(w, text, shell = true, args = [w.input, w.out]) {
  fs.writeFileSync(w.input, typeof text === 'string' || Buffer.isBuffer(text) ? text : JSON.stringify(text));
  return spawnSync(shell ? 'bash' : process.execPath,
    [path.join(here, shell ? 'tests/test.sh' : 'test/verify.mjs'), ...args],
    {cwd: w.root, encoding: 'utf8', timeout: 5000});
}
function reward(w) { return JSON.parse(fs.readFileSync(w.reward)); }
function stale(w) { fs.writeFileSync(w.reward, '{"reward":1}'); }

test('saved fixture and inclusive budgets recompute canonical result', t => {
  const w = workspace(t);
  for (const shell of [false, true]) {
    const evidence = fixture();
    for (const actions of [0, 80]) for (const wallMs of [0, 119999.5, 120000]) {
      evidence.observed.actions = actions; evidence.observed.wallMs = wallMs;
      assert.equal(run(w, evidence, shell).status, 0);
      assert.equal(reward(w).reward, 1);
      assert.deepEqual(reward(w).subRewards, {correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1});
      assert.equal(fs.statSync(w.reward).mode & 0o777, 0o600);
    }
  }
});
const failures = {
  'dirt hauled instead': o => { o.source = [{slot: 1, item: 'minecraft:stone', count: 9}]; o.destination = [{slot: 0, item: 'minecraft:dirt', count: 12}]; },
  'missing stone': o => o.destination[0].count = 8,
  'duplicate stone': o => o.destination[0].count = 10,
  'lost dirt': o => o.source[0].count = 11,
  'stone remains': o => {o.source.push({slot: 1, item: 'minecraft:stone', count: 1}); o.destination[0].count = 8;},
  'stone held': o => {o.hand = [{item: 'minecraft:stone', count: 1}]; o.destination[0].count = 8;},
  'wrong slot': o => o.destination[0].slot = 1,
  'wrong material': o => o.destination[0].item = 'minecraft:cobblestone',
  'wrong moved': o => o.moved = 8,
  'wrong status': o => o.status = 'needs-help',
  'claim attempt': o => o.outOfClaimAttempts = 1,
  'claim refusal': o => o.claimReachRefusals = 1,
  'block mutation': o => o.blocksExact = false,
  'drop': o => o.noDrops = false,
  'action edge': o => o.actions = 81,
  'time edge': o => o.wallMs = 120000.001,
  'model edge': o => o.modelRequests = 1,
};
for (const [name, mutate] of Object.entries(failures)) test(name, t => {
  const w = workspace(t), evidence = fixture(); mutate(evidence.observed);
  const canonical = scoreTask(task, evidence.observed);
  assert.equal(canonical.passed, false);
  stale(w);
  assert.equal(run(w, evidence).status, 1);
  assert.equal(reward(w).reward, 0);
  for (const key of Object.keys(reward(w).subRewards)) assert.equal(reward(w).subRewards[key], Number(canonical[key]));
});
const malformed = {
  'foreign task': e => e.taskId = 'haul-count',
  'foreign source': e => e.sourceSha256 = '0'.repeat(64),
  'missing source': e => delete e.sourceSha256,
  'unknown envelope': e => e.reward = 1,
  'supplied pass': e => e.observed.passed = true,
  'supplied budget': e => e.budget = {actions: 1000},
  'wrong version': e => e.version = 2,
  'missing counter': e => delete e.observed.actions,
  'fractional counter': e => e.observed.actions = 0.5,
  'unsafe counter': e => e.observed.actions = Number.MAX_SAFE_INTEGER + 1,
  'negative counter': e => e.observed.actions = -1,
  'negative time': e => e.observed.wallMs = -1,
  'string boolean': e => e.observed.noDrops = 'true',
  'duplicate slot': e => e.observed.source.push({...e.observed.source[0]}),
  'fractional stack': e => e.observed.source[0].count = 12.5,
  'unknown inventory field': e => e.observed.source[0].extra = true,
  'unknown item': e => e.observed.source[0].item = 'minecraft:diamond',
};
for (const [name, mutate] of Object.entries(malformed)) test(`rejects ${name} and clears stale reward`, t => {
  const w = workspace(t), evidence = fixture(); mutate(evidence); stale(w);
  const result = run(w, evidence);
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.stdout, ''); assert.equal(fs.existsSync(w.reward), false);
});
test('bounded bytes, malformed JSON and UTF-8, missing input, extra args', t => {
  const w = workspace(t), json = JSON.stringify(fixture());
  assert.equal(run(w, json + ' '.repeat(MAX_BYTES - Buffer.byteLength(json))).status, 0);
  for (const text of ['{', 'null', '[]', '{}', '{"reward":1}', json + ' '.repeat(MAX_BYTES + 1 - Buffer.byteLength(json)),
    json.replace('120000', '1e999'), Buffer.from([0xff])]) {
    stale(w); assert.equal(run(w, text).status, 2); assert.equal(fs.existsSync(w.reward), false);
  }
  for (const args of [[path.join(w.root, 'missing'), w.out], [w.input, w.out, 'extra']]) {
    stale(w); assert.equal(run(w, fixture(), true, args).status, 2); assert.equal(fs.existsSync(w.reward), false);
  }
  for (const value of [NaN, Infinity]) {
    const e = fixture(); e.observed.wallMs = value; assert.throws(() => verifyObservation(e));
  }
});
test('output symlinks never modify target; dangling and hard-linked stale rewards are removed', t => {
  const w = workspace(t), target = path.join(w.root, 'target');
  fs.writeFileSync(target, '{"reward":1}');
  for (const name of [target, path.join(w.root, 'absent')]) {
    fs.symlinkSync(name, w.reward);
    assert.equal(run(w, fixture()).status, 2);
    assert.equal(fs.existsSync(w.reward), false);
    assert.equal(fs.readFileSync(target, 'utf8'), '{"reward":1}');
  }
  fs.linkSync(target, w.reward);
  assert.equal(run(w, '{').status, 2); assert.equal(fs.existsSync(w.reward), false);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"reward":1}');
});
test('input/output collision clears stale positive rather than retaining it', t => {
  const w = workspace(t); stale(w);
  assert.equal(run(w, fixture(), true, [w.reward, w.out]).status, 2);
  assert.equal(fs.existsSync(w.reward), false);
});
test('input links, nonregular files, output parent links and traversal rejected', t => {
  const w = workspace(t), link = path.join(w.root, 'link');
  fs.writeFileSync(w.input, JSON.stringify(fixture())); fs.symlinkSync(w.input, link);
  assert.equal(run(w, fixture(), true, [link, w.out]).status, 2); fs.unlinkSync(link);
  fs.linkSync(w.input, link);
  assert.equal(run(w, fixture(), true, [link, w.out]).status, 2); fs.unlinkSync(link);
  fs.symlinkSync(w.root, link);
  for (const args of [[path.join(link, 'evidence.json'), w.out], [w.input, path.join(link, 'out')],
    [`${link}/../evidence.json`, w.out]]) assert.equal(run(w, fixture(), true, args).status, 2);
  const fifo = path.join(w.root, 'fifo');
  assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  assert.equal(run(w, fixture(), true, [fifo, w.out]).status, 2);
});
test('atomic rename leaves open old inode unchanged and no temp files', t => {
  const w = workspace(t); stale(w); const old = fs.openSync(w.reward, 'r');
  try {
    assert.equal(run(w, fixture()).status, 0);
    assert.equal(fs.readFileSync(old, 'utf8'), '{"reward":1}');
    assert.deepEqual(fs.readdirSync(w.out), ['reward.json']);
    assert.equal(reward(w).reward, 1);
  } finally { fs.closeSync(old); }
});
