import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../mine-iron.js';
import { translate } from '../adapter.mjs';
import { validateContract } from '../schema.mjs';
import { MinecraftRunner } from '../runner.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';

const json = x => JSON.parse(JSON.stringify(x));
const ore = name => ({ name, pos: { x: 2, y: 64, z: 0 }, dist: 2 });
function direct(params = { total: 3 }) {
  const o = { task: { id: 'iron', params }, sequence: 0, items: { 'minecraft:stone_pickaxe': 1 },
    own: { hp: 20, pos: { x: 0, y: 64, z: 0 } }, entities: [], near: [], view: [] };
  const s = { o, m: {} };
  s.tick = () => {
    o.sequence++;
    const out = policy(o, s.m);
    if (out.act) {
      const { op, payload } = translate(out.act, fullConfig);
      validateContract(payload, `ops/${op}.json`);
    }
    return out;
  };
  s.receipt = (act, status = 'done', code = 'explored') => {
    o.act = { tag: act.tag, status, code, note: 'fixture', evidence: { pos: { ...o.own.pos }, found: false } };
    return s.tick();
  };
  return s;
}
test('direct: four canonical surface legs total, including JSON restore and inventory changes', () => {
  const s = direct(), tags = new Set();
  for (const dir of ['east', 'south', 'west', 'north']) {
    const act = s.tick().act;
    assert.deepEqual({ ...act, tag: undefined }, { kind: 'explore', seconds: 10, dir, distance: 16, timeout: 15, tag: undefined });
    tags.add(act.tag);
    s.m = json(s.m);
    const search = s.m.search;
    s.o.act = { tag: 'foreign', status: 'done' };
    assert.deepEqual(s.tick(), {}); assert.equal(s.m.search, search);
    assert.deepEqual(s.receipt(act), {});
    s.o.items['minecraft:dirt'] = search; // no budget reset on unrelated progress
  }
  assert.equal(tags.size, 4);
  assert.match(s.tick().failed, /none_found.*bounded search/);
});
for (const name of ['minecraft:iron_ore', 'minecraft:deepslate_iron_ore']) test(`direct: fresh ${name} after search is collected, inventory alone completes`, () => {
  const s = direct(), act = s.tick().act;
  s.o.near = [ore(name)];
  assert.deepEqual(s.receipt(act), {});
  const collect = s.tick().act;
  assert.equal(collect.kind, 'collect'); assert.equal(collect.block, name); assert.equal(s.m.search, 1);
  s.o.items['minecraft:raw_iron'] = 3;
  assert.deepEqual(s.tick(), {}); // stock cannot bypass pending receipt
  assert.deepEqual(s.receipt(collect, 'done', 'collected'), {});
  assert.deepEqual(s.tick(), { done: true });
});
test('direct: discovered ore does not reset the total search budget', () => {
  const s = direct();
  const first = s.tick().act; s.receipt(first);
  s.o.near = [ore('minecraft:iron_ore')];
  const collect = s.tick().act; s.receipt(collect, 'done', 'collected');
  s.o.near = []; s.o.items['minecraft:raw_iron'] = 1;
  for (let i = 0; i < 3; i++) s.receipt(s.tick().act);
  assert.match(s.tick().failed, /none_found/);
});
for (const change of [s => s.o.own.hp = 7, s => s.o.entities = [{ kind: 'minecraft:zombie', dist: 2 }],
  s => s.o.near = [ore('minecraft:lava')]]) test('direct: danger fences new search and smelt but consumes pending receipt first', () => {
  const s = direct(), act = s.tick().act; change(s);
  assert.deepEqual(s.receipt(act), {});
  assert.ok(s.tick().failed); assert.equal(s.m.search, 1);
  const smelt = direct({ total: 3, smelt: true }); smelt.o.items['minecraft:raw_iron'] = 3; change(smelt);
  assert.ok(smelt.tick().failed);
});
test('direct: rejection is consumed before carried-stock completion; stock and smelt branches remain canonical', () => {
  const s = direct(), act = s.tick().act;
  s.o.items['minecraft:iron_ingot'] = 3;
  assert.match(s.receipt(act, 'rejected', 'not_in_claim').failed, /not_in_claim/);
  assert.deepEqual(directStock().tick(), { done: true });
  const smelt = direct({ total: 3, smelt: true }); smelt.o.items['minecraft:raw_iron'] = 3;
  assert.equal(smelt.tick().act.kind, 'smelt');
});
function directStock() { const s = direct(); s.o.items['minecraft:raw_iron'] = 3; return s; }
function setup(params = { total: 3 }) {
  const io = new SurvivalAide(); io.blocks.clear(); io.items = { 'minecraft:stone_pickaxe': 1 };
  const task = { id: 'iron-runner', skill: 'mine-iron', params };
  const options = { io, config: fullConfig, task };
  return { io, options, runner: new MinecraftRunner(options) };
}
const acts = io => io.calls.filter(c => c.method === 'act');
async function finish(s, ticks = 20) {
  for (let i = 0; i < ticks && s.runner.state.status === 'running'; i++) await s.runner.tick();
  for (const c of acts(s.io)) {
    const op = Object.keys(fullConfig.operations).find(op => fullConfig.operations[op] === c.name);
    validateContract(c.payload, `ops/${op}.json`);
  }
}
test('runner: no ore exhausts exactly four canonical surface searches across JSON restore', async () => {
  const s = setup(); await s.runner.tick();
  assert.equal(s.runner.state.mem.search, 1);
  s.runner = new MinecraftRunner({ ...s.options, snapshot: json(s.runner.state) });
  await finish(s);
  assert.equal(s.runner.state.status, 'failed'); assert.match(s.runner.state.error, /none_found/);
  assert.deepEqual(acts(s.io).map(c => c.payload.args.dir), ['east', 'south', 'west', 'north']);
});
test('runner: newly observed iron is collected after receipt consumption, then smelted', async () => {
  const s = setup({ total: 3, smelt: true }); await s.runner.tick();
  for (let i = 1; i <= 3; i++) s.io.blocks.set(`${i},64,0`, 'minecraft:iron_ore');
  await finish(s);
  assert.equal(s.runner.state.status, 'done', s.runner.state.error);
  assert.deepEqual(acts(s.io).map(c => c.name), ['fixture_explore', fullConfig.operations['mc.collect'], 'fixture_smelt']);
  assert.equal(s.io.items['minecraft:iron_ingot'], 3);
});
test('runner: rejection cannot be hidden by carried stock or JSON restore', async () => {
  const s = setup(); s.io.failures.push({ status: 'rejected', code: 'not_in_claim', note: '', evidence: {} });
  await s.runner.tick(); s.io.items['minecraft:raw_iron'] = 3;
  s.runner = new MinecraftRunner({ ...s.options, snapshot: json(s.runner.state) });
  await finish(s);
  assert.equal(s.runner.state.status, 'failed'); assert.match(s.runner.state.error, /not_in_claim/);
  assert.equal(acts(s.io).length, 1);
});
test('runner: danger after search consumes receipt then stops, without another act', async () => {
  const s = setup(); await s.runner.tick(); s.io.hp = 7;
  assert.equal((await s.runner.tick()).status, 'running');
  assert.equal(s.runner.state.mem.a._tag, undefined);
  await finish(s); assert.equal(s.runner.state.status, 'failed'); assert.match(s.runner.state.error, /hurt/);
  assert.equal(acts(s.io).length, 1);
});
for (const failure of [new Error('lost reply'), { status: 'done', code: 'explored', note: '', evidence: {} }])
  test('runner: uncertain exploration stays unknown after restore, no replay even with stock', async () => {
    const s = setup(); s.io.failures.push(failure); await s.runner.tick();
    assert.equal(s.runner.state.status, 'outcome_unknown'); s.io.items['minecraft:raw_iron'] = 3;
    s.runner = new MinecraftRunner({ ...s.options, snapshot: json(s.runner.state) });
    await s.runner.tick(); assert.equal(s.runner.state.status, 'outcome_unknown'); assert.equal(acts(s.io).length, 1);
  });
test('runner: in-flight checkpoint restore never replays search', async () => {
  const s = setup(); let snapshot;
  s.runner.save = async state => { if (state.status === 'in_flight') snapshot = json(state); };
  await s.runner.tick(); assert.ok(snapshot);
  s.runner = new MinecraftRunner({ ...s.options, snapshot });
  await s.runner.tick(); assert.equal(s.runner.state.status, 'outcome_unknown'); assert.equal(acts(s.io).length, 1);
});
test('runner: carried stock completes with no search', async () => {
  const s = setup(); s.io.items['minecraft:raw_iron'] = 3;
  await finish(s); assert.equal(s.runner.state.status, 'done'); assert.equal(acts(s.io).length, 0);
});
