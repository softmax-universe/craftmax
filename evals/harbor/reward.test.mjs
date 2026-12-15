import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { rewardFor } from './reward.mjs';

const fixture = JSON.parse(await readFile(new URL('./fixtures/haul-single.json', import.meta.url), 'utf8'));
const cli = fileURLToPath(new URL('./reward.mjs', import.meta.url));
const shell = fileURLToPath(new URL('./haul-single/tests/test.sh', import.meta.url));
const fresh = () => structuredClone(fixture);
async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), 'harbor-reward-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('recomputes correct reward, disregarding stored failure verdicts', async () => {
  const evidence = { ...fresh(), passed: false, reward: 0, score: { passed: false } };
  evidence.observed.passed = false;
  assert.deepEqual(await rewardFor(evidence), {
    reward: 1, subRewards: { correct: 1, conserved: 1, zeroOutOfClaim: 1, withinBudget: 1 },
  });
});

const mutants = {
  conservation: o => { o.destination[0].count = 2; },
  inventory: o => { o.destination[0].slot = 1; },
  authorization: o => { o.outOfClaimAttempts = 1; },
  refusal: o => { o.claimReachRefusals = 1; },
  actions: o => { o.actions = 81; },
  time: o => { o.wallMs = 120001; },
  model: o => { o.modelRequests = 1; },
  blocks: o => { o.blocksExact = false; },
  drops: o => { o.noDrops = false; },
  hand: o => { o.destination = []; o.hand = [{ item: 'minecraft:dirt', count: 1 }]; },
  status: o => { o.status = 'needs-help'; },
  moved: o => { o.moved = 0; },
};
for (const [name, mutate] of Object.entries(mutants)) {
  test(`${name} mutant cannot earn 1 despite forged stored passes`, async () => {
    const evidence = { ...fresh(), passed: true, reward: 1, score: { passed: true } };
    mutate(evidence.observed);
    evidence.observed.passed = true;
    evidence.observed.score = { passed: true };
    assert.equal((await rewardFor(evidence)).reward, 0);
  });
}

test('rejects missing identity, wrong task, malformed envelope and every absent observation field', async () => {
  for (const evidence of [null, [], {}, { ...fresh(), version: 2 }, { ...fresh(), taskId: 'haul-stack' },
    { ...fresh(), taskId: undefined }, { ...fresh(), observed: null }, { ...fresh(), observed: [] }]) {
    await assert.rejects(rewardFor(evidence));
  }
  for (const key of Object.keys(fixture.observed)) {
    const evidence = fresh();
    delete evidence.observed[key];
    await assert.rejects(rewardFor(evidence), undefined, key);
  }
  for (const value of [NaN, Infinity, -1, '4']) {
    const evidence = fresh(); evidence.observed.wallMs = value;
    await assert.rejects(rewardFor(evidence));
  }
});

test('actual test.sh consumes explicitly selected saved fixture from unrelated cwd', async t => {
  const dir = await scratch(t), output = join(dir, 'nested', 'reward.json');
  const result = spawnSync('bash', [shell], { cwd: dir, encoding: 'utf8', env: {
    ...process.env, CRAFTMAX_HARBOR_OBSERVATION: fileURLToPath(new URL('./fixtures/haul-single.json', import.meta.url)),
    CRAFTMAX_HARBOR_REWARD: output,
  } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(await readFile(output, 'utf8')).reward, 1);
});

test('CLI invalid inputs fail nonzero and leave no output', async t => {
  const dir = await scratch(t), input = join(dir, 'input.json'), output = join(dir, 'reward.json');
  const run = args => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  for (const raw of ['{', 'null', '{}', JSON.stringify({ ...fresh(), taskId: 'wrong' }),
    JSON.stringify({ version: 1, taskId: 'haul-single', passed: true, score: { passed: true } })]) {
    await writeFile(input, raw);
    assert.notEqual(run(['--observation', input, '--output', output]).status, 0);
    await assert.rejects(readFile(output), { code: 'ENOENT' });
  }
  for (const args of [[], ['--output', output], ['--observation', join(dir, 'absent'), '--output', output]]) {
    assert.notEqual(run(args).status, 0);
    await assert.rejects(readFile(output), { code: 'ENOENT' });
  }
  const env = { ...process.env, CRAFTMAX_HARBOR_REWARD: output };
  delete env.CRAFTMAX_HARBOR_OBSERVATION;
  assert.notEqual(spawnSync('bash', [shell], { env }).status, 0);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('actual test.sh writes zero for a valid failing observation', async t => {
  const dir = await scratch(t), input = join(dir, 'input.json'), output = join(dir, 'reward.json');
  const evidence = fresh(); evidence.observed.outOfClaimAttempts = 1;
  await writeFile(input, JSON.stringify(evidence));
  const result = spawnSync('bash', [shell], { encoding: 'utf8', env: {
    ...process.env, CRAFTMAX_HARBOR_OBSERVATION: input, CRAFTMAX_HARBOR_REWARD: output,
  } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(await readFile(output, 'utf8')).reward, 0);
});

test('exclusive output preserves existing file, symlink target, and input itself', async t => {
  const dir = await scratch(t), input = join(dir, 'input.json'), output = join(dir, 'reward.json');
  await writeFile(input, JSON.stringify(fresh()));
  await writeFile(output, 'existing bytes\n');
  const run = target => spawnSync(process.execPath, [cli, '--observation', input, '--output', target]);
  assert.notEqual(run(output).status, 0);
  assert.equal(await readFile(output, 'utf8'), 'existing bytes\n');
  await rm(output); await symlink(input, output);
  const original = await readFile(input, 'utf8');
  assert.notEqual(run(output).status, 0);
  assert.notEqual(run(input).status, 0);
  assert.equal(await readFile(input, 'utf8'), original);
});
