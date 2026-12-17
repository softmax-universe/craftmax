import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { scoreMaze, MAZE_VERSION as version, MAZE_LIMITS as limits } from './maze-score.mjs';
const binding = { actorId: 'pip', worldId: 'maze-world', dimension: 'minecraft:overworld', runId: 'run-1' };
const exit = { x: -2, y: 64, z: 8 };
const relics = [{ item: 'minecraft:echo_shard', count: 2 }, { item: 'minecraft:emerald', count: 1 }];
const loot = { 'minecraft:echo_shard': 2, 'minecraft:emerald': 1 };
const obs = (tick, patch = {}) => ({ fixtureId: 'maze-1', ...binding, tick,
  source: 'trusted-world-observer/v1', evidenceId: `read-${tick}`, inventory: {},
  position: { x: 0, y: 65, z: 0 }, exitBlock: { ...exit, block: 'minecraft:lodestone' }, ...patch });
const atExit = { ...exit, y: exit.y + 1 };
const input = (observations = [obs(100), obs(200)], patch = {}) => ({ version,
  fixture: { id: 'maze-1', ...binding, startTick: 100, deadlineTick: 200, relics, exit },
  complete: true, observations, ...patch });
const winning = tick => obs(tick, { inventory: loot, position: atExit });
const score = rows => scoreMaze(input(rows));
const cli = (value, args = []) => spawnSync(process.execPath,
  [new URL('./maze-score.mjs', import.meta.url).pathname, ...args],
  { input: Buffer.isBuffer(value) ? value : JSON.stringify(value), encoding: 'utf8', timeout: 5000, maxBuffer: 65536 });

test('timely same-observation designated relic possession and lodestone exit pass without mutation', () => {
  const v = input([obs(100), winning(150), obs(200)]), before = structuredClone(v);
  const r = scoreMaze(v);
  assert.equal(r.status, 'pass');
  assert.equal(r.proof, 'offline');
  assert.deepEqual(r.witness, { tick: 150, elapsedTicks: 50, evidenceId: 'read-150' });
  assert.deepEqual(v, before);
  assert.equal(score([winning(100), obs(200)]).witness.tick, 100);
  assert.equal(score([obs(100), winning(200)]).status, 'pass');
});

test('relic-only, exit-only, idle and late escape fail for complete coverage', () => {
  for (const middle of [obs(150, { inventory: loot }), obs(150, { position: atExit }), obs(150)]) {
    assert.equal(score([obs(100), middle, obs(200)]).status, 'failure');
  }
  assert.equal(score([obs(100), obs(200), winning(201)]).status, 'failure');
});

test('never carries inventory or exit forward, and requires all exact relic counts', () => {
  assert.equal(score([obs(100, { inventory: loot }), obs(200, { position: atExit })]).status, 'failure');
  assert.equal(score([obs(100, { position: atExit }), obs(200, { inventory: loot })]).status, 'failure');
  for (const inventory of [{ 'minecraft:echo_shard': 1, 'minecraft:emerald': 1 },
    { 'minecraft:echo_shard': 2 }, { 'minecraft:emerald_block': 10 }, {}]) {
    assert.equal(score([obs(100), obs(200, { inventory, position: atExit })]).status, 'failure');
  }
  assert.equal(score([obs(100), winning(150), obs(200)]).witness.tick, 150);
});

test('exit is exact feet cell above fixture lodestone, not proximity or block assertion', () => {
  for (const position of [{ ...atExit, x: -1 }, exit, { ...atExit, z: 9 }]) {
    assert.equal(score([obs(100), obs(200, { inventory: loot, position })]).status, 'failure');
  }
  assert.equal(score([obs(100), obs(200, { inventory: loot, position: atExit,
    exitBlock: { ...exit, block: 'minecraft:stone' } })]).status, 'failure');
  assert.throws(() => score([obs(100), obs(200, { exitBlock: { ...exit, x: 0, block: 'minecraft:lodestone' } })]), TypeError);
});

test('missing, partial and open coverage stay unknown; positive witness needs no negative coverage', () => {
  for (const v of [input([]), input([winning(201)]), input([obs(150)]), input([obs(100)]),
    input([obs(100), obs(200)], { complete: false }),
    ...['inventory', 'position', 'exitBlock'].map(k => input([obs(100), obs(150, { [k]: null }), obs(200)]))]) {
    assert.equal(scoreMaze(v).status, 'unknown');
  }
  for (const k of ['inventory', 'position', 'exitBlock']) {
    assert.equal(score([obs(100), obs(200, { [k]: null })]).status, 'unknown');
  }
  assert.equal(scoreMaze(input([winning(150)], { complete: false })).status, 'pass');
});

test('foreign actor/world/dimension/run/fixture and untrusted prose are rejected, even after pass', () => {
  for (const k of [...Object.keys(binding), 'fixtureId', 'source']) {
    assert.throws(() => score([winning(100), obs(200, { [k]: 'foreign' })]), TypeError);
  }
  for (const patch of [{ modelAssertion: 'escaped' }, { source: 'model' }, { evidenceId: '' }]) {
    assert.throws(() => score([obs(100, patch), winning(200)]), TypeError);
  }
  assert.throws(() => scoreMaze({ ...input(), modelAssertion: true }), TypeError);
});

test('malformed scope, time, inventory and coordinates reject without coercion', () => {
  for (const v of [null, [], 1, 'pass', new Date()]) assert.throws(() => scoreMaze(v), TypeError);
  for (const bad of [NaN, Infinity, -1, 1.5, '150', true, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => score([obs(bad)]), TypeError);
    assert.throws(() => score([obs(100, { inventory: { 'minecraft:echo_shard': bad } })]), TypeError);
  }
  for (const x of [NaN, Infinity, 1.5, '150', true, 30000001, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => score([obs(100, { position: { ...atExit, x } })]), TypeError);
  }
  for (const rows of [[obs(99)], [obs(150), obs(140)], [obs(100), obs(100, { evidenceId: 'two' })],
    [obs(100), obs(200, { evidenceId: 'read-100' })], new Array(1), [null]]) assert.throws(() => score(rows), TypeError);
  for (const patch of [{ version: 'v2' }, { complete: 1 }, { observations: {} }]) {
    assert.throws(() => scoreMaze(input(undefined, patch)), TypeError);
  }
  for (const patch of [{ relics: [] }, { relics: [...relics, relics[0]] }, { relics: [{ item: 'emerald', count: 1 }] },
    { deadlineTick: 100 }, { deadlineTick: 12101 }, { actorId: '' }]) {
    const v = input(); Object.assign(v.fixture, patch); assert.throws(() => scoreMaze(v), TypeError);
  }
  for (const inventory of [[], 'loot', { emerald: 1 }, { 'minecraft:emerald': 2305 }]) {
    assert.throws(() => score([obs(100, { inventory })]), TypeError);
  }
});

test('bounded arrays and data-only records reject oversized inputs, getters and sparse arrays', () => {
  assert.throws(() => score(new Array(limits.observations + 1)), TypeError);
  const huge = Object.fromEntries(Array.from({ length: limits.items + 1 }, (_, i) => [`minecraft:item_${i}`, 1]));
  assert.throws(() => score([obs(100, { inventory: huge })]), TypeError);
  const v = input(); v.fixture.relics = new Array(limits.relics + 1);
  assert.throws(() => scoreMaze(v), TypeError);
  const getter = Object.defineProperty({}, 'minecraft:emerald', { get() { throw Error('getter executed'); } });
  assert.throws(() => score([obs(100, { inventory: getter })]), TypeError);
  const rows = [obs(100)]; Object.defineProperty(rows, '0', { get() { throw Error('getter executed'); } });
  assert.throws(() => score(rows), TypeError);
  const top = input(); Object.defineProperty(top, 'complete', { get() { throw Error('getter executed'); } });
  assert.throws(() => scoreMaze(top), TypeError);
});

test('actual stdin CLI emits offline pass, failure and unknown with distinct malformed exit', () => {
  for (const [v, status, code] of [[input([winning(150)]), 'pass', 0], [input(), 'failure', 1],
    [input([]), 'unknown', 1]]) {
    const r = cli(v); assert.equal(r.status, code, r.stderr);
    assert.equal(JSON.parse(r.stdout).status, status);
    assert.equal(JSON.parse(r.stdout).proof, 'offline');
    assert.equal(r.stderr, '');
  }
  for (const [bytes, args] of [[Buffer.from('{private-canary'), []], [Buffer.from([0xff]), []],
    [Buffer.alloc(limits.bytes + 1, 32), []], [input(), ['--live']], [input(), ['file.json']]]) {
    const r = cli(bytes, args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, 'maze-score: invalid input\n');
  }
});
