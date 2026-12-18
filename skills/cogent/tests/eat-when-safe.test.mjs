// Synthetic registered-policy tests, not physical Minecraft delivery proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MinecraftRunner } from '../runner.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';

const make = (io, options = {}) => new MinecraftRunner({
  io, config: fullConfig, task: { id: 'eat-safe', skill: 'eat-when-hungry', params: {} }, ...options,
});
const acts = io => io.calls.filter(c => c.method === 'act');
const nearby = kind => ({ kind: `minecraft:${kind}`, pos: { x: 2, y: 64, z: 0 } });
const dangers = [
  ['hostile', io => { io.mobs = [nearby('zombie')]; }, /hostile close/],
  ['low health', io => { io.hp = 7; }, /hurt: retreat/],
  ...['water', 'lava', 'fire', 'magma_block'].map(block => [block,
    io => { io.blocks.set('2,64,0', `minecraft:${block}`); }, /liquid or fire close/]),
];

test('safe hungry registered policy eats carried food exactly once using canonical mc.eat', async () => {
  const io = new SurvivalAide(), runner = make(io);
  assert.equal((await runner.tick()).status, 'running');
  assert.equal(runner.state.last.code, 'eaten');
  assert.equal((await runner.tick()).status, 'done');
  await runner.tick();
  assert.equal(acts(io).length, 1);
  assert.equal(acts(io)[0].name, fullConfig.operations['mc.eat']);
  assert.deepEqual(acts(io)[0].payload, { body: fullConfig.body, deadline_s: 30, args: { item: 'minecraft:bread' } });
  assert.equal(io.items['minecraft:bread'], 7);
});

for (const [name, arrange, reason] of dangers) test(`${name} refuses a new eat with zero acts`, async () => {
  const io = new SurvivalAide(); arrange(io);
  const runner = make(io);
  assert.equal((await runner.tick()).status, 'failed');
  assert.match(runner.state.error, reason);
  await runner.tick();
  assert.equal(acts(io).length, 0);
});

for (const animal of ['cow', 'sheep', 'pig', 'chicken']) test(`nearby ${animal} does not block eating`, async () => {
  const io = new SurvivalAide(); io.mobs = [nearby(animal)];
  const runner = make(io);
  await runner.tick();
  assert.equal((await runner.tick()).status, 'done');
  assert.equal(acts(io).length, 1);
});

test('missing explicit food observation refuses even with carried food', async () => {
  const io = new SurvivalAide(), pull = io.pull.bind(io);
  io.pull = async (...args) => {
    const value = await pull(...args);
    if (args[0] === fullConfig.survival) delete value.food;
    return value;
  };
  const runner = make(io);
  assert.equal((await runner.tick()).status, 'failed');
  assert.match(runner.state.error, /unsupported observation: food/);
  assert.equal(acts(io).length, 0);
});

test('missing carried food refuses without gathering or eating', async () => {
  const io = new SurvivalAide(); delete io.items['minecraft:bread'];
  const runner = make(io);
  assert.equal((await runner.tick()).status, 'failed');
  assert.match(runner.state.error, /no food/);
  assert.equal(acts(io).length, 0);
});

for (const [name, arrange] of dangers) test(`${name} after eat consumes terminal receipt before danger without duplicating`, async () => {
  const io = new SurvivalAide(), runner = make(io);
  await runner.tick();
  assert.ok(runner.state.mem._tag);
  arrange(io);
  // Keep hunger low and remove the selected food: only the receipt can settle this eat.
  io.food = 10; delete io.items['minecraft:bread'];
  assert.equal((await runner.tick()).status, 'done');
  assert.equal(runner.state.mem._tag, undefined);
  assert.equal(runner.state.mem.done, true);
  assert.equal(acts(io).length, 1);
});

test('danger cannot hide a rejected terminal receipt', async () => {
  const io = new SurvivalAide();
  io.failures.push({ status: 'rejected', code: 'not_in_claim', note: 'eat denied', evidence: {} });
  const runner = make(io); await runner.tick();
  io.hp = 7;
  assert.equal((await runner.tick()).status, 'failed');
  assert.match(runner.state.error, /not_in_claim/);
  assert.doesNotMatch(runner.state.error, /retreat/);
  assert.equal(acts(io).length, 1);
});

test('uncertain eat never resends on later ticks or restart, even after danger clears', async () => {
  const io = new SurvivalAide(); io.failures.push(new Error('receipt lost'));
  const runner = make(io);
  assert.equal((await runner.tick()).status, 'outcome_unknown');
  io.hp = 7; await runner.tick(); io.hp = 20;
  const restored = make(io, { snapshot: runner.state });
  assert.equal((await restored.tick()).status, 'outcome_unknown');
  assert.equal(acts(io).length, 1);
});
