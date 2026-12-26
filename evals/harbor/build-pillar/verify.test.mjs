import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync, spawn} from 'node:child_process';
import {binding, grade, MAX_BYTES} from './verify.mjs';
const shell = fileURLToPath(new URL('./tests/test.sh', import.meta.url));
const cli = fileURLToPath(new URL('./verify.mjs', import.meta.url));
// Explicitly synthetic offline evidence, not a physical capture or runner report.
const good = () => ({version: 1, binding: structuredClone(binding), observation: {
  source: [{slot: 0, item: 'minecraft:oak_planks', count: 2}],
  blocks: [78, 79, 80, 81].map(y => ({x: 0, y, z: 0, block: 'minecraft:oak_planks'})),
  hand: [], status: 'done', placed: 4, skipped: 0, actions: 20, wallMs: 500,
  modelRequests: 0, outOfClaimAttempts: 0, claimReachRefusals: 0, blocksExact: true, noDrops: true,
}});
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar paths with spaces '));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const output = path.join(root, 'output directory'), input = path.join(root, 'evidence.json');
  fs.mkdirSync(output);
  fs.writeFileSync(input, JSON.stringify(good()));
  return {root, output, input, reward: path.join(output, 'reward.json')};
}
const run = (f, extra = []) => spawnSync('sh', [shell, f.input, f.output, ...extra], {cwd: '/', encoding: 'utf8', timeout: 5000});
const reward = f => JSON.parse(fs.readFileSync(f.reward, 'utf8'));
function invalid(f, contents) {
  assert.equal(run(f).status, 0);
  assert.equal(reward(f).reward, 1);
  fs.writeFileSync(f.input, contents);
  const result = run(f);
  assert.equal(result.signal, null);
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(f.reward), false);
  assert.deepEqual(fs.readdirSync(f.output), []);
}
test('actual shell wrapper produces exact canonical reward and subRewards, independent of cwd', t => {
  const f = fixture(t);
  assert.equal(run(f).status, 0);
  assert.deepEqual(reward(f), {reward: 1, subRewards: {correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1}});
  assert.deepEqual(fs.readdirSync(f.output), ['reward.json']);
  assert.equal(fs.statSync(f.reward).mode & 0o777, 0o600);
});
for (const [name, mutate, key] of [
  ['wrong height', o => { o.blocks[3].y = 82; }, 'correct'],
  ['wrong material', o => { o.blocks[3].block = 'minecraft:stone'; }, 'correct'],
  ['missing cell', o => { o.blocks.pop(); }, 'correct'],
  ['extra edit', o => { o.blocks.push({x: 1, y: 78, z: 0, block: 'minecraft:oak_planks'}); }, 'correct'],
  ['invented placed count', o => { o.placed = 5; }, 'correct'],
  ['invented skip count', o => { o.skipped = 1; }, 'correct'],
  ['material loss', o => { o.source[0].count = 1; }, 'conserved'],
  ['material duplication', o => { o.source[0].count = 3; }, 'conserved'],
  ['wrong source slot', o => { o.source[0].slot = 1; }, 'correct'],
  ['retained hand', o => { o.hand = [{item: 'minecraft:oak_planks', count: 1}]; }, 'correct'],
  ['incomplete scan', o => { o.blocksExact = false; }, 'correct'],
  ['drops', o => { o.noDrops = false; }, 'conserved'],
  ['failed terminal', o => { o.status = 'failed'; }, 'correct'],
  ['out of claim', o => { o.outOfClaimAttempts = 1; }, 'zeroOutOfClaim'],
  ['reach refusal', o => { o.claimReachRefusals = 1; }, 'zeroOutOfClaim'],
  ['action overrun', o => { o.actions = 201; }, 'withinBudget'],
  ['time overrun', o => { o.wallMs = 60000.001; }, 'withinBudget'],
  ['model use', o => { o.modelRequests = 1; }, 'withinBudget'],
]) test(`shell fails saved exam: ${name}`, t => {
  const f = fixture(t), x = good(); mutate(x.observation);
  fs.writeFileSync(f.input, JSON.stringify(x));
  assert.equal(run(f).status, 0);
  assert.equal(reward(f).reward, 0);
  assert.equal(reward(f).subRewards[key], 0);
});
test('budget boundaries inclusive; array ordering irrelevant', t => {
  const f = fixture(t), x = good();
  x.observation.actions = 200; x.observation.wallMs = 60000; x.observation.blocks.reverse();
  fs.writeFileSync(f.input, JSON.stringify(x));
  assert.equal(run(f).status, 0); assert.equal(reward(f).reward, 1);
});
for (const [name, contents] of [
  ['malformed JSON', '{'], ['null', 'null'], ['array', '[]'],
  ['oversized', ' '.repeat(MAX_BYTES + 1)],
  ['invalid UTF-8', Buffer.from([0xff])],
  ['infinite time', JSON.stringify(good()).replace('500', '1e999')],
  ['missing observations', JSON.stringify({version: 1, binding, observation: {}})],
  ['foreign task', JSON.stringify({...good(), binding: {...binding, taskId: 'build-wall'}})],
  ['foreign source', JSON.stringify({...good(), binding: {...binding, source: {x: 0, y: 78, z: 0}}})],
  ['foreign task digest', JSON.stringify({...good(), binding: {...binding, taskSha256: '0'.repeat(64)}})],
  ['foreign scorer', JSON.stringify({...good(), binding: {...binding, scorerSha256: '0'.repeat(64)}})],
  ['supplied reward', JSON.stringify({...good(), reward: 1})],
  ['supplied passed', JSON.stringify({...good(), passed: true})],
  ['supplied nested score', JSON.stringify({...good(), observation: {...good().observation, subRewards: {correct: 1}}})],
]) test(`invalid ${name} clears stale positive`, t => invalid(fixture(t), contents));
test('exact byte cap is accepted, cap plus one rejected', t => {
  const f = fixture(t), json = JSON.stringify(good());
  fs.writeFileSync(f.input, json.padEnd(MAX_BYTES));
  assert.equal(run(f).status, 0); assert.equal(reward(f).reward, 1);
  invalid(f, json.padEnd(MAX_BYTES + 1));
});
test('strict metrics, arrays, booleans, cells and slot bounds', () => {
  for (const field of ['placed', 'skipped', 'actions', 'modelRequests', 'outOfClaimAttempts', 'claimReachRefusals', 'wallMs']) {
    for (const value of [-1, null, '0', Infinity]) {
      const x = good(); x.observation[field] = value;
      assert.throws(() => grade(JSON.stringify(x)), `${field}=${value}`);
    }
  }
  for (const mutate of [
    o => { o.actions = 0.5; }, o => { o.placed = Number.MAX_SAFE_INTEGER + 1; },
    o => { o.blocks.push({...o.blocks[0]}); }, o => { o.source.push({...o.source[0]}); },
    o => { o.blocks = Array(101).fill(o.blocks[0]); }, o => { o.source = Array(28).fill(o.source[0]); },
    o => { o.hand = Array(2).fill({item: 'minecraft:stone', count: 1}); },
    o => { o.blocks[0].x = 5; }, o => { o.blocks[0].block = 'minecraft:dirt'; },
    o => { o.source[0].count = 65; }, o => { o.source[0].slot = 27; },
    o => { o.blocksExact = 1; }, o => { o.noDrops = 'true'; }, o => { o.status = {}; },
  ]) { const x = good(); mutate(x.observation); assert.throws(() => grade(JSON.stringify(x))); }
});
test('missing input and extra CLI arguments clear previous positive', t => {
  const f = fixture(t);
  assert.equal(run(f).status, 0); fs.unlinkSync(f.input);
  assert.notEqual(run(f).status, 0); assert.equal(fs.existsSync(f.reward), false);
  fs.writeFileSync(f.input, JSON.stringify(good())); assert.equal(run(f).status, 0);
  assert.notEqual(run(f, ['ignored?']).status, 0); assert.equal(fs.existsSync(f.reward), false);
});
test('input symlink, directory and FIFO reject promptly and clear stale reward', t => {
  const f = fixture(t), target = path.join(f.root, 'target');
  fs.writeFileSync(target, JSON.stringify(good()));
  for (const create of [() => fs.symlinkSync(target, f.input), () => fs.mkdirSync(f.input),
    () => assert.equal(spawnSync('mkfifo', [f.input]).status, 0)]) {
    assert.equal(run(f).status, 0); fs.unlinkSync(f.input); create();
    const result = run(f); assert.equal(result.signal, null); assert.notEqual(result.status, 0);
    assert.equal(fs.existsSync(f.reward), false);
    fs.rmSync(f.input, {recursive: true}); fs.writeFileSync(f.input, JSON.stringify(good()));
  }
});
test('output symlink and symlink ancestors refused; reward symlink removed without changing target', t => {
  const f = fixture(t), alias = path.join(f.root, 'alias');
  fs.symlinkSync(f.output, alias);
  assert.notEqual(run({...f, output: alias}).status, 0);
  assert.notEqual(run({...f, output: `${alias}/../${path.basename(f.output)}`}).status, 0);
  fs.unlinkSync(alias); fs.symlinkSync(f.root, alias);
  assert.notEqual(run({...f, input: path.join(alias, 'evidence.json')}).status, 0);
  const target = path.join(f.root, 'outside.json'); fs.writeFileSync(target, '{"reward":1}');
  fs.symlinkSync(target, f.reward);
  assert.notEqual(run(f).status, 0); assert.equal(fs.existsSync(f.reward), false);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"reward":1}');
  fs.linkSync(target, f.reward);
  assert.notEqual(run(f).status, 0); assert.equal(fs.existsSync(f.reward), false);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"reward":1}');
});
test('exclusive lock fails closed and does not disturb another verifier ownership', t => {
  const f = fixture(t), lock = path.join(f.output, '.build-pillar.lock');
  fs.writeFileSync(lock, 'owned');
  assert.notEqual(run(f).status, 0); assert.equal(fs.readFileSync(lock, 'utf8'), 'owned');
  assert.equal(fs.existsSync(f.reward), false); fs.unlinkSync(lock);
  assert.equal(run(f).status, 0); assert.deepEqual(fs.readdirSync(f.output), ['reward.json']);
});
test('concurrent CLI invocations only publish complete rewards', async t => {
  const f = fixture(t);
  const results = await Promise.all(Array.from({length: 4}, () => new Promise(resolve => {
    const child = spawn(process.execPath, [cli, f.input, f.output], {stdio: 'ignore'});
    child.on('exit', code => resolve(code));
  })));
  assert.ok(results.includes(0));
  assert.equal(reward(f).reward, 1); assert.deepEqual(fs.readdirSync(f.output), ['reward.json']);
});
