import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../haul.js';
import { FixtureAide, finish, source, destination } from './fixture.mjs';

const params = (a = source, b = destination) => ({ source: a, destination: b, item: 'minecraft:oak_log', count: 5 });
const key = p => `${p.x},${p.y},${p.z}`;
const actions = io => io.calls.filter(c => c.method === 'act');

for (const endpoint of ['source', 'destination']) for (const value of [NaN, Infinity, -Infinity, 2.5, '2', undefined]) {
  test(`invalid ${endpoint} coordinate ${String(value)} fails before actions`, () => {
    const p = params();
    p[endpoint] = { ...p[endpoint], x: value };
    const result = policy({ task: { params: p } }, {});
    assert.match(result.failed, /finite integer/);
    assert.equal(result.act, undefined);
  });
}

test('identical coordinates (distinct objects) fail before navigation or transfer', async () => {
  const io = new FixtureAide();
  const { result } = await finish('haul', params(source, { ...source }), io);
  assert.match(result.failed, /distinct/);
  assert.deepEqual(actions(io), []);
  assert.equal(io.chests.get(key(source))['minecraft:oak_log'], 80);
});

for (const name of ['minecraft:chest', 'minecraft:trapped_chest']) for (const delta of [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }]) {
  test(`observed adjacent ${name} ${JSON.stringify(delta)} refuses shared inventory`, async () => {
    const io = new FixtureAide(), dest = { x: source.x + delta.x, y: source.y, z: source.z + delta.z };
    io.blocks.set(key(source), name);
    io.blocks.set(key(dest), name);
    io.chests.set(key(dest), io.chests.get(key(source)));
    const { result } = await finish('haul', params(source, dest), io);
    assert.match(result.failed, /share one inventory/);
    assert.deepEqual(actions(io), []);
    assert.equal(io.chests.get(key(source))['minecraft:oak_log'], 80);
  });
}

for (const projection of ['near', 'scan']) test(`contradictory ${projection} endpoint observation fails before actions`, async () => {
  const io = new FixtureAide(), state = io.state.bind(io);
  io.state = () => {
    const s = state();
    s.data[projection].push({ pos: { ...source }, block: 'minecraft:barrel' });
    return s;
  };
  const { result } = await finish('haul', params(), io);
  assert.match(result.failed, /contradictory/);
  assert.deepEqual(actions(io), []);
});

for (const [name, dest] of [
  ['minecraft:barrel', { x: source.x + 1, y: source.y, z: source.z }],
  ['minecraft:chest', destination],
  ['minecraft:chest', { ...source, y: source.y + 1 }],
  ['minecraft:trapped_chest', destination],
]) test(`distinct ${name} at ${key(dest)} conserves items despite equal totals and partial transfers`, async () => {
  const io = new FixtureAide();
  io.blocks.set(key(source), name);
  io.blocks.set(key(dest), name);
  io.chests.set(key(dest), { 'minecraft:oak_log': 80 });
  io.transferLimit = 2;
  const held = io.items['minecraft:oak_log'];
  const { result, runner } = await finish('haul', params(source, dest), io);
  assert.equal(result.status, 'done');
  assert.equal(runner.state.mem.delivered, 5);
  assert.equal(io.chests.get(key(source))['minecraft:oak_log'], 75);
  assert.equal(io.chests.get(key(dest))['minecraft:oak_log'], 85);
  assert.equal(io.items['minecraft:oak_log'], held);
});

test('unobserved adjacent endpoint identity fails closed before any action', () => {
  const dest = { ...source, x: source.x + 1 };
  const result = policy({ task: { params: params(source, dest) }, near: [{ name: 'minecraft:chest', pos: source }] }, {});
  assert.match(result.failed, /must be observed/);
  assert.equal(result.act, undefined);
});

test('endpoint observations persist when endpoints leave the current view', () => {
  const mem = {};
  const obs = { task: { params: params(), id: 'haul' }, sequence: 1, near: [{ name: 'minecraft:chest', pos: source }] };
  assert.equal(policy(obs, mem).act.kind, 'goto');
  const result = policy({ ...obs, near: [{ name: 'minecraft:barrel', pos: source }] }, mem);
  assert.match(result.failed, /contradictory/);
  assert.equal(result.act, undefined);
});
