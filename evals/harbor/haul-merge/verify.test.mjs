import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verifyObservation, MAX_BYTES } from './verify.mjs';

import { validateCorpus, scoreTask } from '../../jobs/score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const saved = validateCorpus(JSON.parse(fs.readFileSync(new URL('../../jobs/tasks.json', import.meta.url), 'utf8')))
  .tasks.find(t => t.id === 'haul-merge');
test('saved scene, stock, job, expectation and budgets remain exact', () => {
  assert.deepEqual(saved, {
    id: 'haul-merge', category: 'haul',
    world: { source: [{ slot: 0, item: 'minecraft:dirt', count: 16 }],
      destination: [{ slot: 0, item: 'minecraft:dirt', count: 32 }], hand: [] },
    job: { kind: 'haul', params: {} },
    expected: { source: [], destination: [{ slot: 0, item: 'minecraft:dirt', count: 48 }],
      hand: [], status: 'done', moved: 16, modelRequests: 0 },
    budget: { actions: 80, wallMs: 120000, modelRequests: 0 }
  });
});
// Synthetic test evidence, never a trusted capture or physical qualification.
const fixture = () => ({ version: 1, taskId: 'haul-merge', observed: {
  source: [],
  destination: [{ slot: 0, item: 'minecraft:dirt', count: 48 }], hand: [],
  status: 'done', moved: 16, actions: 80, wallMs: 120000, modelRequests: 0,
  outOfClaimAttempts: 0, claimReachRefusals: 0, blocksExact: true, noDrops: true
} });
const changed = fn => { const f = fixture(); fn(f.observed, f); return f; };
function rejected(input) {
  let result;
  try { result = verifyObservation(input); } catch { return; }
  assert.equal(result.reward, 0);
}

test('exact merge with original budgets passes all canonical flags', () => {
  const result = verifyObservation(fixture());
  assert.equal(result.reward, 1);
  assert.deepEqual(result.subRewards, { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 });
});
for (const moved of [0, 1, 15, 17]) test(`moving ${moved} is not exact merge`, () => {
  rejected(changed(o => {
    o.source = moved < 16 ? [{ slot: 0, item: 'minecraft:dirt', count: 16 - moved }] : [];
    o.destination[0].count = 32 + moved; o.moved = moved;
  }));
});
const failures = {
  'duplicate items': o => o.destination[0].count = 64,
  'unexplained hand': o => o.hand = [{ item: 'minecraft:dirt', count: 1 }],
  drops: o => o.noDrops = false,
  blocks: o => o.blocksExact = false,
  'wrong item': o => o.destination[0].item = 'minecraft:stone',
  'wrong slot': o => o.destination[0].slot = 1,
  'duplicate slot': o => o.destination.push({ ...o.destination[0] }),
  'missing source': o => delete o.source,
  'missing hand': o => delete o.hand,
  'missing noDrops': o => delete o.noDrops,
  'supplied reward': o => o.reward = 1,
  'claim attempt': o => o.outOfClaimAttempts = 1,
  'claim refusal': o => o.claimReachRefusals = 1,
  'action budget': o => o.actions = 81,
  'wall budget': o => o.wallMs = 120001,
  'model budget': o => o.modelRequests = 1,
  'status alone': o => o.destination = [],
  'wrong status': o => o.status = 'needs-help',
  'fractional count': o => o.destination[0].count = 47.5,
  'nonfinite wall': o => o.wallMs = Infinity,
  'NaN actions': o => o.actions = NaN,
  'negative metric': o => o.actions = -1,
  'string boolean': o => o.noDrops = 'true',
  'null source': o => o.source = null,
  'oversized': o => o.status = 'x'.repeat(MAX_BYTES)
};
for (const [name, fn] of Object.entries(failures)) test(`refuses ${name}`, () => rejected(changed(fn)));
test('identity and envelope are mandatory, never caller-supplied task/budgets', () => {
  for (const f of [null, [], {}, { reward: 1, status: 'done' },
    { ...fixture(), taskId: 'haul-single' }, { ...fixture(), version: 2 },
    { ...fixture(), budget: { actions: 999 } }]) rejected(f);
});

test('complete observations required; every omitted field is invalid', () => {
  for (const key of Object.keys(fixture().observed)) {
    const f = changed(o => delete o[key]);
    assert.throws(() => verifyObservation(f), key);
  }
});
test('no-op conserves stock but cannot pass; split stacks are not a merge', () => {
  const idle = changed(o => {
    Object.assign(o, structuredClone(saved.world), { moved: 0, actions: 0 });
  });
  const result = verifyObservation(idle);
  assert.equal(result.reward, 0);
  assert.equal(result.subRewards.conserved, 1);
  assert.equal(result.subRewards.correct, 0);
  rejected(changed(o => o.destination = [
    { slot: 0, item: 'minecraft:dirt', count: 32 },
    { slot: 1, item: 'minecraft:dirt', count: 16 }
  ]));
});
test('deterministic reward exactly reflects canonical scorer without mutating input', () => {
  const f = fixture(), before = structuredClone(f);
  const expected = scoreTask(saved, f.observed);
  const first = verifyObservation(f);
  assert.deepEqual(first.score, expected);
  for (let i = 0; i < 10; i++) assert.equal(JSON.stringify(verifyObservation(f)), JSON.stringify(first));
  assert.deepEqual(f, before);
});

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'haul-merge-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, 'input.json'), out = path.join(root, 'output');
  fs.mkdirSync(out); fs.writeFileSync(input, JSON.stringify(fixture()));
  return { root, input, out, reward: path.join(out, 'reward.json') };
}
function cli(w, shell = false, args = [w.input, w.out]) {
  return spawnSync(shell ? 'bash' : process.execPath,
    shell ? [path.join(here, 'tests/test.sh'), ...args] : [path.join(here, 'verify.mjs'), ...args],
    { encoding: 'utf8', timeout: 5000, cwd: w.root });
}
for (const shell of [false, true]) test(`${shell ? 'shell' : 'CLI'} writes real atomic reward and clears stale positives`, t => {
  const w = workspace(t);
  let run = cli(w, shell);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).reward, 1);
  assert.equal(JSON.parse(fs.readFileSync(w.reward)).reward, 1);
  assert.equal(fs.statSync(w.reward).mode & 0o777, 0o600);
  fs.writeFileSync(w.input, JSON.stringify(changed(o => o.destination[0].count = 16)));
  run = cli(w, shell);
  assert.equal(run.status, 1, run.stderr);
  assert.equal(JSON.parse(fs.readFileSync(w.reward)).reward, 0);
  for (const text of ['{', '{"wallMs":1e999}', 'x'.repeat(MAX_BYTES + 1)]) {
    fs.writeFileSync(w.reward, '{"reward":1}'); fs.writeFileSync(w.input, text);
    run = cli(w, shell);
    assert.equal(run.status, 2);
    assert.equal(fs.existsSync(w.reward), false);
    assert.equal(run.stdout, '');
  }
  assert.deepEqual(fs.readdirSync(w.out), []);
});
test('path safety: input/output symlinks, parent links, hard links, FIFO and collision', t => {
  const w = workspace(t), external = path.join(w.root, 'external');
  fs.writeFileSync(external, 'untouched');
  fs.symlinkSync(external, w.reward);
  assert.equal(cli(w).status, 2);
  assert.equal(fs.readFileSync(external, 'utf8'), 'untouched');
  assert.equal(fs.existsSync(w.reward), false);
  fs.symlinkSync(path.join(w.root, 'absent'), w.reward);
  assert.equal(cli(w).status, 2);
  assert.equal(fs.existsSync(w.reward), false);
  const link = path.join(w.root, 'link'); fs.symlinkSync(w.input, link);
  assert.equal(cli(w, false, [link, w.out]).status, 2);
  fs.unlinkSync(link); fs.symlinkSync(w.root, link);
  assert.equal(cli(w, false, [path.join(link, 'input.json'), w.out]).status, 2);
  assert.equal(cli(w, false, [w.input, path.join(link, 'output')]).status, 2);
  const hard = path.join(w.root, 'hard'); fs.linkSync(w.input, hard);
  assert.equal(cli(w, false, [hard, w.out]).status, 2); fs.unlinkSync(hard);
  fs.writeFileSync(w.reward, 'collision');
  assert.equal(cli(w, false, [w.reward, w.out]).status, 2);
  assert.equal(fs.readFileSync(w.reward, 'utf8'), 'collision'); fs.unlinkSync(w.reward);
  if (process.platform !== 'win32') {
    const fifo = path.join(w.root, 'fifo');
    assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
    assert.equal(cli(w, false, [fifo, w.out]).status, 2);
  }
  assert.equal(cli(w, false, [w.input, w.out, 'extra']).status, 2);
  assert.equal(fs.existsSync(w.reward), false);
});
test('parent traversal is refused before normalization', t => {
  const w = workspace(t);
  const other = path.join(w.root, 'other'); fs.mkdirSync(other);
  const link = path.join(w.root, 'link'); fs.symlinkSync(other, link);
  // Do not let resolve() silently erase an unvalidated symlink component.
  const traversal = `${link}/../input.json`;
  assert.equal(cli(w, false, [traversal, w.out]).status, 2);
  assert.equal(cli(w, false, [w.input, `${link}/../output`]).status, 2);
  assert.equal(fs.existsSync(w.reward), false);
});
test('symlinked checkout entry point executes and clears stale positive on invalid input', t => {
  const w = workspace(t), link = path.join(w.root, 'checkout');
  fs.symlinkSync(here, link);
  const run = () => spawnSync('bash', [path.join(link, 'tests/test.sh'), w.input, w.out],
    { encoding: 'utf8', timeout: 5000 });
  assert.equal(run().status, 0);
  assert.equal(JSON.parse(fs.readFileSync(w.reward)).reward, 1);
  fs.writeFileSync(w.input, '{');
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
  assert.equal(fs.existsSync(w.reward), false);
});
test('hard-linked old reward is unlinked, without modifying other name', t => {
  const w = workspace(t), alias = path.join(w.root, 'old-reward');
  fs.writeFileSync(alias, '{"reward":1}'); fs.linkSync(alias, w.reward);
  fs.writeFileSync(w.input, '{');
  assert.equal(cli(w).status, 2);
  assert.equal(fs.existsSync(w.reward), false);
  assert.equal(fs.readFileSync(alias, 'utf8'), '{"reward":1}');
});
test('replacement is rename-atomic and leaves no temporary files', t => {
  const w = workspace(t);
  fs.writeFileSync(w.reward, '{"reward":1}');
  // An open reader retains the old inode, not a truncated/partially-written JSON.
  const old = fs.openSync(w.reward, 'r');
  try {
    assert.equal(cli(w).status, 0);
    assert.equal(fs.readFileSync(old, 'utf8'), '{"reward":1}');
    assert.deepEqual(fs.readdirSync(w.out), ['reward.json']);
    assert.equal(JSON.parse(fs.readFileSync(w.reward)).score.passed, true);
  } finally { fs.closeSync(old); }
});