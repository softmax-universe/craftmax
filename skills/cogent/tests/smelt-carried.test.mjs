import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../smelt-carried.js';
import { translate } from '../adapter.mjs';

const raw = 'minecraft:raw_iron', out = 'minecraft:iron_ingot', coal = 'minecraft:coal';
const stack = (slot, item, count, components = '') => ({ slot, item, count, components });
function fixture() {
  return {
    app: 'fixture', body: 'h_test', world: 'world-a', custody: 'incarnation-1', expectedOwner: 'owner',
    connected: true, truncated: false, bodyTask: null, now: 10000, observedAt: 10000, sequence: 1,
    owner: { player: 'owner', online: true, stop_epoch: 'stop-1', presence_epoch: 'presence-1' },
    claim: { min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 100, z: 10 } }, own: { pos: { x: 0, y: 64, z: 0 } },
    operations: ['mc.smelt'], task: { id: 'batch', params: { enabled: true, item: raw, recipe: 'minecraft:iron_ingot_from_smelting_raw_iron', count: 2, timeout: 30 } },
    smelt: { authoritative: true, at: 10000, profile: 'paper-detached-coal-v1', stationsComplete: true,
      recipe: { unique: true, id: 'minecraft:iron_ingot_from_smelting_raw_iron', input: raw, output: out, yield: 1, cookTicks: 200, station: 'minecraft:furnace' },
      inventory: [stack(0, raw, 4), stack(1, coal, 2)],
      stations: [{ id: 'furnace-1', world: 'world-a', kind: 'minecraft:furnace', pos: { x: 1, y: 64, z: 0 }, loaded: true, visible: true, authorized: true, locked: false, empty: true, viewers: 0, burnTicks: 0, cookTicks: 0, bodyDistance: 2, eyeDistance: 2 }] },
  };
}
function advance(o, ms = 21000) { o.now += ms; o.observedAt = o.smelt.at = o.now; o.sequence++; }
function complete(o, tag) {
  advance(o); o.smelt.inventory = [stack(0, raw, 2), stack(1, coal, 1), stack(2, out, 2)];
  o.act = { tag, status: 'done', code: 'smelted', note: '', evidence: { item: out, count: 2 } };
}
test('one canonical smelt, exact receipt plus fresh inventory, duplicate idempotence', () => {
  const o = fixture(), m = {};
  const r = policy(o, m); assert.equal(r.act.kind, 'smelt');
  assert.deepEqual(translate(r.act, { body: o.body, operations: { 'mc.smelt': 'smelt' } }).payload.args, { item: raw, count: 2 });
  complete(o, r.act.tag); assert.deepEqual(policy(o, m), { done: true });
  assert.deepEqual(policy(o, m), { done: true });
});
const refusals = {
  'opt in': o => { o.task.params.enabled = false; },
  'explicit recipe': o => { delete o.task.params.recipe; },
  'count bound': o => { o.task.params.count = 65; },
  'time bound': o => { o.task.params.timeout = 20; },
  'unsupported op': o => { o.operations = []; },
  'string capability is not an operation list': o => { o.operations = 'mc.smelt_disabled'; },
  'array input ID': o => { o.task.params.item = [raw]; o.smelt.recipe.input = [raw]; o.smelt.inventory[0].item = [raw]; },
  'array output ID': o => { o.smelt.recipe.output = [out]; },
  'array inventory ID': o => { o.smelt.inventory[0].item = [raw]; },
  'unknown profile': o => { delete o.smelt.profile; },
  'normalized inventory is not component authority': o => { delete o.smelt.inventory; o.items = { [raw]: 4, [coal]: 2 }; },
  'insufficient raw': o => { o.smelt.inventory[0].count = 1; },
  'fuel absent': o => { o.smelt.inventory.pop(); },
  'burning station does not fund batch': o => { o.smelt.inventory.pop(); o.smelt.stations[0].burnTicks = 400; },
  'burning station even with carried fuel': o => { o.smelt.stations[0].burnTicks = 1; },
  'insufficient fuel': o => { o.task.params.count = 9; o.task.params.timeout = 60; o.smelt.recipe.cookTicks = 20; o.smelt.inventory[0].count = 9; o.smelt.inventory[1].count = 1; },
  'raw reserve': o => { o.task.params.reserve = { [raw]: 3 }; },
  'fuel reserve': o => { o.task.params.reserve = { [coal]: 2 }; },
  'custom raw is not plain': o => { o.smelt.inventory[0].components = 'custom-name'; },
  'custom fuel is not plain': o => { o.smelt.inventory[1].components = 'custom-name'; },
  'unknown components': o => { delete o.smelt.inventory[0].components; },
  'ambiguous stations': o => { o.smelt.stations.push(structuredClone(o.smelt.stations[0])); },
  'incomplete station census': o => { delete o.smelt.stationsComplete; },
  'unknown station': o => { delete o.smelt.stations[0].empty; },
  'busy station': o => { o.smelt.stations[0].cookTicks = 1; },
  'station outside claim': o => { o.smelt.stations[0].pos.x = 50; },
  'station unloaded': o => { o.smelt.stations[0].loaded = false; },
  'station invisible': o => { o.smelt.stations[0].visible = false; },
  'station locked': o => { o.smelt.stations[0].locked = true; },
  'station too far': o => { o.smelt.stations[0].eyeDistance = 5; },
  'ambiguous recipe': o => { o.smelt.recipe.unique = false; },
  'stale inventory': o => { o.smelt.at = 1; },
  'stale state': o => { o.observedAt = 1; },
  'future observation': o => { o.smelt.at++; },
  'unknown world': o => { delete o.world; },
  'unknown claim': o => { delete o.claim; },
  'offline': o => { o.owner.online = false; },
};
for (const [name, mutate] of Object.entries(refusals)) test(`refuse before dispatch: ${name}`, () => {
  const o = fixture(), m = {}; mutate(o); const r = policy(o, m);
  assert.ok(r.failed); assert.ok(!r.act); assert.ok(!r.unknown);
  assert.deepEqual(policy(fixture(), m), r); // no implicit resume after a refusal
});
test('custom stacks preserved, reserves kept, charcoal supported and components verified', () => {
  const o = fixture(), m = {};
  o.smelt.inventory = [stack(0, raw, 4), stack(1, 'minecraft:charcoal', 2), stack(2, raw, 1, 'named'), stack(3, coal, 1, 'named')];
  o.task.params.reserve = { [raw]: 2, 'minecraft:charcoal': 1 };
  const r = policy(o, m); assert.ok(r.act); advance(o);
  o.smelt.inventory = [stack(0, raw, 2), stack(1, 'minecraft:charcoal', 1), stack(2, raw, 1, 'named'), stack(3, coal, 1, 'named'), stack(4, out, 2)];
  o.act = { tag: r.act.tag, status: 'done', code: 'smelted', note: '', evidence: { item: out, count: 2 } };
  assert.deepEqual(policy(o, m), { done: true });
});
const fences = {
  Stop: o => { o.owner.stop_epoch = 'stop-2'; },
  offline: o => { o.owner.online = false; },
  'online ABA': o => { o.owner.presence_epoch = 'presence-2'; },
  'body ABA': o => { o.custody = 'incarnation-2'; },
  'world transfer': o => { o.world = 'world-b'; },
  'owner transfer': o => { o.owner.player = 'other'; },
  disconnect: o => { o.connected = false; },
  'claim replacement': o => { o.claim = null; },
  'station replacement': o => { o.smelt.stations[0].id = 'replacement'; },
  'intent replacement': o => { o.task.params.count = 3; },
};
for (const [name, mutate] of Object.entries(fences)) test(`${name} latches uncertainty despite late exact receipt`, () => {
  const o = fixture(), m = {}; const { act } = policy(o, m); complete(o, act.tag); mutate(o);
  const r = policy(o, m); assert.ok(r.failed && r.unknown); assert.ok(!r.act);
  const back = fixture(); complete(back, act.tag); assert.deepEqual(policy(back, m), r);
});
for (const status of ['failed', 'rejected', 'cancelled', 'timed_out']) test(`${status}/partial receipt is never resent`, () => {
  const o = fixture(), m = {}; const { act } = policy(o, m); complete(o, act.tag);
  o.act.status = status; const r = policy(o, m); assert.ok(r.failed && r.unknown);
  o.act.status = 'done'; assert.deepEqual(policy(o, m), r);
});
for (const name of ['partial count', 'wrong output', 'inventory mismatch', 'custom stack changed', 'stale post inventory', 'missing sequence', 'invalid sequence', 'inventory predates dispatch', 'late receipt', 'wrong code']) test(`uncertain: ${name}`, () => {
  const o = fixture(), m = {}; const { act } = policy(o, m); complete(o, act.tag);
  if (name === 'partial count') o.act.evidence.count = 1;
  if (name === 'wrong output') o.act.evidence.item = 'minecraft:diamond';
  if (name === 'inventory mismatch') o.smelt.inventory[0].count++;
  if (name === 'custom stack changed') o.smelt.inventory[2].components = 'named';
  if (name === 'stale post inventory') o.smelt.at = 10000;
  if (name === 'missing sequence') delete o.sequence;
  if (name === 'invalid sequence') o.sequence = '2';
  if (name === 'inventory predates dispatch') {
    const start = fixture(); start.smelt.at = 9000; const prior = {};
    const sent = policy(start, prior); complete(start, sent.act.tag);
    start.now = start.observedAt = 11000; start.smelt.at = 9500;
    const r = policy(start, prior); assert.ok(r.failed && r.unknown); assert.ok(!r.act); return;
  }
  if (name === 'late receipt') advance(o, 31000);
  if (name === 'wrong code') o.act.code = 'crafted';
  const r = policy(o, m); assert.ok(r.failed && r.unknown); assert.ok(!r.act);
});
test('unrelated/duplicate old receipt waits once, expires and never resends after checkpoint restore', () => {
  const o = fixture(); let m = {}; const { act } = policy(o, m); advance(o, 1000);
  o.act = { tag: 'old', status: 'done', code: 'smelted', note: '', evidence: { item: out, count: 2 } };
  assert.deepEqual(policy(o, m), {}); m = JSON.parse(JSON.stringify(m));
  assert.deepEqual(policy(o, m), {}); advance(o, 31000); o.act.tag = act.tag;
  const r = policy(o, m); assert.ok(r.failed && r.unknown); assert.deepEqual(policy(o, m), r);
});
