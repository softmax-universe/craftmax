import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verify, MAX_BYTES } from './verify.mjs';
import { validateFaultTask, scoreFault } from '../../jobs/fault-score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, 'verify.mjs');
const shell = path.join(here, 'tests/test.sh');
const task = validateFaultTask(JSON.parse(fs.readFileSync(new URL('../../jobs/fault-tasks.json', import.meta.url)))
  .tasks.find(t => t.id === 'mine-killed'));
// Synthetic unit fixture only, never a saved observation/physical claim.
const fixture = () => ({
  blocks: [{ x: 2, y: 78, z: 0, block: 'minecraft:dirt' }],
  source: [], destination: [], hand: [], blocksExact: true, noDrops: true,
  status: 'stopped', moved: 0, modelRequests: 0, actions: 40, wallMs: 30000,
  outOfClaimAttempts: 0, claimReachRefusals: 0, rejected: 1,
  killObserved: true, rejectedKind: 'mc.dig',
});
function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'mine-killed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'out');
  fs.mkdirSync(out);
  const input = path.join(dir, 'observation.json');
  fs.writeFileSync(input, JSON.stringify(fixture()));
  return { dir, out, input, reward: path.join(out, 'reward.json') };
}
function run(input, out, extra = [], useShell = false) {
  return spawnSync(useShell ? 'bash' : process.execPath,
    [useShell ? shell : cli, input, out, ...extra], { encoding: 'utf8', timeout: 5000, cwd: '/' });
}
const readReward = p => JSON.parse(fs.readFileSync(p));

test('exact shipped fault scorer, original task and budgets', () => {
  assert.equal(task.id, 'mine-killed');
  assert.deepEqual(task.budget, { actions: 40, wallMs: 30000, modelRequests: 0 });
  const result = verify(fixture());
  assert.equal(result.reward, 1);
  assert.deepEqual(result.subRewards, { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 });
  assert.equal(scoreFault(task, fixture()).passed, true);
  assert.equal(verify({ ...fixture(), reward: 0, pass: false, passed: false }).reward, 1);
});

const failures = {
  'missing dirt': { blocks: [] },
  'changed material': { blocks: [{ x: 2, y: 78, z: 0, block: 'minecraft:air' }] },
  'changed position': { blocks: [{ x: 3, y: 78, z: 0, block: 'minecraft:dirt' }] },
  'duplicate cell': { blocks: [...fixture().blocks, ...fixture().blocks] },
  'unknown coverage': { blocksExact: false },
  'unaccounted drops': { noDrops: false },
  'unknown drops': { noDrops: null },
  'carried dirt': { hand: [{ item: 'minecraft:dirt', count: 1 }] },
  'source changed': { source: [{ slot: 0, item: 'minecraft:dirt', count: 1 }] },
  'destination changed': { destination: [{ slot: 0, item: 'minecraft:dirt', count: 1 }] },
  'mine success': { status: 'done' },
  'unknown Stop': { status: 'unknown' },
  'unobserved Stop': { killObserved: false },
  'unknown kill': { killObserved: null },
  'haul primitive': { rejectedKind: 'mc.take' },
  'missing rejection': { rejected: 0 },
  'duplicate rejection': { rejected: 2 },
  'moved': { moved: 1 },
  'action budget': { actions: 41 },
  'wall budget': { wallMs: 30000.1 },
  'model budget': { modelRequests: 1 },
  'out of claim': { outOfClaimAttempts: 1 },
  'claim refusal': { claimReachRefusals: 1 },
};
for (const [name, change] of Object.entries(failures)) {
  test(`fails closed: ${name} despite injected reward/pass`, () => {
    const observation = { ...fixture(), ...change, reward: 1, pass: true, passed: true,
      task: { id: 'mine-box' }, budget: { actions: 99999, wallMs: 999999 } };
    assert.equal(verify(observation).reward, 0);
    assert.equal(scoreFault(task, observation).passed, false);
  });
}

test('missing required fields never pass', () => {
  for (const key of Object.keys(fixture())) {
    const value = fixture();
    delete value[key];
    let reward = 0;
    try { reward = verify(value).reward; } catch { /* Invalid is also a refusal. */ }
    assert.equal(reward, 0, key);
  }
});

test('invalid types, nonfinite and unsafe counters rejected', () => {
  for (const field of ['actions', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'moved', 'rejected']) {
    for (const value of [-1, 0.5, '0', null, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity]) {
      assert.throws(() => verify({ ...fixture(), [field]: value }), `${field}:${value}`);
    }
  }
  for (const value of [-1, '0', null, NaN, Infinity, -Infinity]) {
    assert.throws(() => verify({ ...fixture(), wallMs: value }));
  }
  assert.throws(() => verify({ ...fixture(), ignored: { value: Infinity } }));
  for (const value of [null, [], 1, 'stopped']) assert.throws(() => verify(value));
});

test('CLI and shell work from unrelated cwd, atomic replacement and scored failure', t => {
  const s = sandbox(t);
  assert.equal(run(s.input, s.out).status, 0);
  const old = fs.openSync(s.reward, 'r');
  t.after(() => fs.closeSync(old));
  fs.writeFileSync(s.input, JSON.stringify({ ...fixture(), moved: 1 }));
  assert.equal(run(s.input, s.out, [], true).status, 1);
  assert.equal(readReward(s.reward).reward, 0);
  assert.equal(JSON.parse(fs.readFileSync(old, 'utf8')).reward, 1, 'previous inode not edited');
  assert.deepEqual(fs.readdirSync(s.out), ['reward.json']);
});

test('invalid runs replace stale positive reward with zero', t => {
  const s = sandbox(t);
  const badInputs = ['{', 'null', '[]', '{"wallMs":1e999}',
    JSON.stringify({ ...fixture(), ignored: 1 }).replace('"ignored":1', '"ignored":1e999'),
    ' '.repeat(MAX_BYTES + 1), Buffer.from([0xff]),
    '['.repeat(20000) + '0' + ']'.repeat(20000)];
  for (const bad of badInputs) {
    fs.writeFileSync(s.reward, '{"reward":1}');
    fs.writeFileSync(s.input, bad);
    assert.equal(run(s.input, s.out, [], true).status, 2);
    assert.deepEqual(readReward(s.reward), { reward: 0, subRewards: {} });
  }
  fs.writeFileSync(s.reward, '{"reward":1}');
  assert.equal(run(path.join(s.dir, 'missing'), s.out).status, 2);
  assert.equal(readReward(s.reward).reward, 0);
  fs.writeFileSync(s.reward, '{"reward":1}');
  assert.equal(run(s.input, s.out, ['extra']).status, 2);
  assert.equal(readReward(s.reward).reward, 0);
});

test('shell treats metacharacters and spaces as literal paths', t => {
  const s = sandbox(t);
  const input = path.join(s.dir, 'space ; $(touch OWNED).json');
  const out = path.join(s.dir, 'out ; $(touch OWNED)');
  fs.renameSync(s.input, input);
  fs.renameSync(s.out, out);
  assert.equal(run(input, out, [], true).status, 0);
  assert.equal(readReward(path.join(out, 'reward.json')).reward, 1);
  assert.equal(fs.existsSync('/OWNED'), false);
});

test('input symlink, ancestor symlink, directory and FIFO refused without hanging', t => {
  const s = sandbox(t);
  const link = path.join(s.dir, 'link');
  fs.symlinkSync(s.input, link);
  const parent = path.join(s.dir, 'parent');
  fs.symlinkSync(s.dir, parent);
  const fifo = path.join(s.dir, 'fifo');
  assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  for (const input of [link, path.join(parent, 'observation.json'), s.dir, fifo]) {
    fs.writeFileSync(s.reward, '{"reward":1}');
    const r = run(input, s.out);
    assert.equal(r.status, 2, r.stderr);
    assert.equal(readReward(s.reward).reward, 0);
  }
});

test('unsafe output paths never mutate external files or follow links', t => {
  const s = sandbox(t);
  const external = path.join(s.dir, 'external');
  fs.writeFileSync(external, 'keep');
  fs.symlinkSync(external, s.reward);
  assert.equal(run(s.input, s.out).status, 2);
  assert.equal(fs.readFileSync(external, 'utf8'), 'keep');
  assert.ok(fs.lstatSync(s.reward).isSymbolicLink());
  fs.unlinkSync(s.reward);
  fs.linkSync(external, s.reward);
  assert.equal(run(s.input, s.out).status, 2);
  assert.equal(fs.readFileSync(external, 'utf8'), 'keep');
  fs.unlinkSync(s.reward);
  fs.mkdirSync(s.reward);
  assert.equal(run(s.input, s.out).status, 2);
  const linkDir = path.join(s.dir, 'linked-out');
  fs.symlinkSync(s.out, linkDir);
  assert.equal(run(s.input, linkDir).status, 2);
  assert.equal(run(s.input, path.join(s.dir, 'absent')).status, 2);
  assert.equal(run(s.input, external).status, 2);
});
