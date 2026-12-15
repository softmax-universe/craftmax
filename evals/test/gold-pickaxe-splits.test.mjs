import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreGoldPickaxeSplits as score, GOLD_PICKAXE_SPLITS_VERSION as version,
  GOLD_PICKAXE_MILESTONES as vocabulary, GOLD_PICKAXE_LIMITS as limits } from '../arenas/gold-pickaxe-splits.mjs';

const scope = { actorId: 'pip', worldId: 'quarry', runId: 'run-1' };
const obs = (tick, inventory = {}, world = {}) => ({ ...scope, tick, inventory, world,
  source: 'trusted-world-observer/v1', evidenceId: `read-${tick}` });
const input = (observations = [], overrides = {}) => ({ version, ...scope, startTick: 100,
  endTick: 200, observations, ...overrides });
const split = (result, id) => result.milestones.find(m => m.id === id);
const inv = name => ({ [`minecraft:${name}`]: 1 });
const ids = ['log', 'planks', 'crafting_table', 'wooden_pickaxe', 'cobblestone', 'stone_pickaxe',
  'iron_ore', 'furnace', 'iron_ingot', 'iron_pickaxe', 'diamond', 'gold_ore', 'gold_ingot', 'golden_pickaxe'];
const materials = ['oak_log', 'oak_planks', ...ids.slice(2)];

test('frozen versioned fourteen-rung vocabulary and full non-cumulative chain (offline proof)', () => {
  assert.deepEqual(vocabulary.map(m => m.id), ids);
  assert.ok(Object.isFrozen(vocabulary));
  const stream = materials.map((name, i) => obs(100 + i * 2, inv(name)));
  const original = structuredClone(stream);
  const result = score(input(stream));
  assert.equal(result.proof, 'offline');
  assert.equal(result.status, 'pass');
  assert.equal(result.achieved, 14);
  assert.equal(result.total, 14);
  assert.deepEqual(result.milestones.map(m => m.tick), ids.map((_, i) => 100 + i * 2));
  assert.deepEqual(result.milestones.map(m => m.elapsedTicks), ids.map((_, i) => i * 2));
  assert.deepEqual(stream, original);
});

test('idle closed measured stream fails, absent measurements do not', () => {
  const idle = score(input([obs(100), obs(200)]));
  assert.equal(idle.status, 'failure');
  assert.ok(idle.milestones.every(m => m.status === 'failure' && m.tick === null));
  for (const stream of [[], [obs(100, null, null)]]) {
    const result = score(input(stream));
    assert.equal(result.status, 'unmeasured');
    assert.ok(result.milestones.every(m => m.status === 'unmeasured'));
  }
});

test('partial, ongoing and missing channel coverage distinguish unknown/unmeasured/failure', () => {
  const partial = score(input([obs(120, inv('oak_log'), null)]));
  assert.equal(split(partial, 'log').status, 'achieved');
  assert.equal(split(partial, 'planks').status, 'failure');
  assert.equal(split(partial, 'crafting_table').status, 'unknown');
  const ongoing = score(input([obs(120)], { endTick: null }));
  assert.equal(ongoing.status, 'unknown');
  assert.ok(ongoing.milestones.every(m => m.status === 'unknown'));
  const worldOnly = score(input([obs(120, null, inv('furnace'))]));
  assert.equal(split(worldOnly, 'furnace').tick, 120);
  assert.equal(split(worldOnly, 'diamond').status, 'unmeasured');
  assert.equal(split(worldOnly, 'crafting_table').status, 'unknown');
});

test('removal/reacquisition never changes first witness; later pickaxe does not backfill prerequisites', () => {
  const result = score(input([obs(110, inv('oak_log')), obs(115), obs(130, inv('oak_log')),
    obs(190, inv('golden_pickaxe'))]));
  assert.equal(split(result, 'log').tick, 110);
  assert.equal(split(result, 'log').evidenceId, 'read-110');
  assert.equal(split(result, 'golden_pickaxe').tick, 190);
  assert.equal(split(result, 'gold_ingot').tick, null);
  assert.equal(split(result, 'wooden_pickaxe').tick, null);
  assert.equal(result.achieved, 2);
});

test('same tick simultaneous rungs and complementary channels; conflicts rejected', () => {
  const a = obs(100, { ...inv('oak_log'), ...inv('wooden_pickaxe') }, null);
  const b = { ...obs(100, null, inv('crafting_table')), evidenceId: 'world-100' };
  const result = score(input([a, b]));
  assert.equal(result.achieved, 3);
  assert.equal(split(result, 'crafting_table').elapsedTicks, 0);
  assert.doesNotThrow(() => score(input([a, { ...a, evidenceId: 'repeat' }])));
  assert.throws(() => score(input([a, { ...a, evidenceId: 'conflict', inventory: {} }])), /conflicting/);
});

test('only explicit vocabulary counts, world stations not nearby resources', () => {
  const result = score(input([obs(100, { ...inv('oak_log_fake'), ...inv('diamond_block'),
    ...inv('gold_nugget'), ...inv('nether_gold_ore') }, { ...inv('oak_log'), ...inv('diamond'),
    ...inv('furnace') })]));
  assert.equal(result.achieved, 1);
  assert.equal(split(result, 'furnace').tick, 100);
  for (const [name, id] of [['raw_iron', 'iron_ore'], ['deepslate_iron_ore', 'iron_ore'],
    ['raw_gold', 'gold_ore'], ['deepslate_gold_ore', 'gold_ore'], ['stripped_oak_log', 'log'],
    ['warped_planks', 'planks']]) {
    assert.equal(split(score(input([obs(100, inv(name))])), id).tick, 100);
  }
});

test('reject foreign/conflicting provenance, helper prose, unknown versions and fields', () => {
  for (const [key, value] of [['actorId', 'dot'], ['worldId', 'other'], ['runId', 'run-2'],
    ['source', 'helper-report'], ['source', true], ['evidenceId', '']]) {
    assert.throws(() => score(input([{ ...obs(100), [key]: value }])), TypeError);
  }
  assert.throws(() => score(input([obs(100), { ...obs(110), evidenceId: 'read-100' }])), /duplicate/);
  assert.throws(() => score(input([], { version: 'v2' })), /version/);
  assert.throws(() => score(input([{ ...obs(100), helperProse: 'I have a diamond' }])), /unexpected/);
  assert.throws(() => score(input([], { actorId: '' })), /actorId/);
});

test('reject invalid numbers, order, bounds and malformed arrays/records', () => {
  for (const bad of [NaN, Infinity, -Infinity, -1, 1.2, '100', null, true, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => score(input([{ ...obs(100), tick: bad }])), TypeError);
    assert.throws(() => score(input([], { startTick: bad })), TypeError);
    if (bad !== null) assert.throws(() => score(input([], { endTick: bad })), TypeError);
    assert.throws(() => score(input([obs(100, { 'minecraft:diamond': bad })])), TypeError);
  }
  for (const stream of [[obs(99)], [obs(201)], [obs(120), obs(110)], [null], [1], new Array(1)]) {
    assert.throws(() => score(input(stream)), TypeError);
  }
  for (const bad of [null, [], 'x', new Date()]) {
    assert.throws(() => score(bad), TypeError);
  }
  for (const bad of [[], 'diamond', 1, new Date()]) {
    assert.throws(() => score(input([obs(100, bad)])), TypeError);
  }
  assert.throws(() => score(input([], { startTick: 201 })), /precedes/);
  assert.throws(() => score(input([], { observations: {} })), /array/);
  assert.throws(() => score(input([obs(100, { diamond: 1 })])), /item/);
  assert.throws(() => score(input([obs(100, { 'minecraft:diamond': 2147483648 })])), /count/);
  const getter = Object.defineProperty({}, 'minecraft:diamond', { get() { throw Error('executed'); } });
  assert.throws(() => score(input([obs(100, getter)])), /count/);
});

test('bounded observation and item work; max tick integer supported', () => {
  assert.throws(() => score(input(new Array(limits.observations + 1))), /bounded/);
  const huge = Object.fromEntries(Array.from({ length: limits.entries + 1 }, (_, i) => [`minecraft:x_${i}`, 1]));
  assert.throws(() => score(input([obs(100, huge)])), /large/);
  const t = Number.MAX_SAFE_INTEGER;
  assert.equal(split(score(input([obs(t, inv('diamond'))], { startTick: t, endTick: t })), 'diamond').elapsedTicks, 0);
});
