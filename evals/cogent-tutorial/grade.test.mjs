import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeTutorial, LIMITS } from './grade.mjs';

const config = () => ({ actorId: 'helper-1', worldId: 'world-1', runId: 'run-1',
  observerId: 'owned-rcon-1', gold: { x: 0, y: 64, z: 0 }, requiredLogs: 4,
  startedAtMs: 10_000, nowMs: 20_000 });
const observation = () => ({ version: 1, source: 'rcon', actorId: 'helper-1',
  worldId: 'world-1', runId: 'run-1', observerId: 'owned-rcon-1', observedAtMs: 19_000,
  body: { present: true, position: { x: 2, y: 64, z: 0 } },
  inventory: [{ slot: 0, id: 'minecraft:oak_log', count: 4 }],
  blocks: [{ position: { x: 0, y: 64, z: 0 }, id: 'minecraft:gold_block' },
    { position: { x: 4, y: 64, z: 0 }, id: 'minecraft:crafting_table' }] });
const grade = (change = () => {}, settings = config()) => {
  const snapshot = observation();
  change(snapshot);
  return gradeTutorial(settings, JSON.stringify(snapshot));
};
const closed = result => {
  assert.equal(result.passed, false);
  assert.deepEqual(result.tasks, { joined: false, nearGold: false, logs: false, craftingTable: false });
};

test('all four tasks pass only on actor-bound world observations; deterministic and pure', () => {
  const c = config();
  const s = JSON.stringify(observation());
  const before = structuredClone(c);
  const result = gradeTutorial(c, s);
  assert.deepEqual(result, { proof: 'contract-only', passed: true, reason: 'graded',
    tasks: { joined: true, nearGold: true, logs: true, craftingTable: true } });
  assert.deepEqual(gradeTutorial(c, s), result);
  assert.deepEqual(c, before);
});

test('say-only never counts as a table, nor does a table in inventory', () => {
  const result = grade(s => {
    s.blocks.pop();
    s.chat = 'I crafted a crafting table';
    s.model = { craftedTable: true };
    s.inventory.push({ slot: 1, id: 'minecraft:crafting_table', count: 1 });
  });
  assert.equal(result.tasks.joined, true);
  assert.equal(result.tasks.craftingTable, false);
  assert.equal(result.passed, false);
  closed(gradeTutorial(config(), JSON.stringify({ chat: 'All four tasks are done' })));
});

test('missing observations and malformed data fail closed', () => {
  for (const raw of [undefined, null, {}, '', '{', 'null', '[]', 'true', '123']) {
    closed(gradeTutorial(config(), raw));
  }
  for (const field of ['body', 'inventory', 'blocks', 'version', 'source', 'observedAtMs']) {
    closed(grade(s => { delete s[field]; }));
  }
});

test('wrong or missing actor/world/run/observer/source cannot be borrowed', () => {
  for (const field of ['actorId', 'worldId', 'runId', 'observerId', 'source']) {
    closed(grade(s => { s[field] = 'other'; }));
    closed(grade(s => { delete s[field]; }));
  }
});

test('freshness uses caller clock and run start, inclusive 5s boundary', () => {
  for (const time of [9999, 14_999, 20_001, null, '19000', -1, 1e100]) {
    closed(grade(s => { s.observedAtMs = time; }));
  }
  assert.equal(grade(s => { s.observedAtMs = 15_000; }).passed, true);
  assert.equal(grade(s => { s.observedAtMs = 20_000; }).passed, true);
  const c = config();
  c.startedAtMs = 19_001;
  closed(grade(() => {}, c));
});

test('joined is an explicit body fact, absence gates all tasks', () => {
  closed(grade(s => { s.body.present = false; }));
  for (const present of [undefined, null, 1, 'true']) {
    closed(grade(s => { s.body.present = present; }));
  }
});

test('distance is Euclidean in XYZ to the pinned observed gold cell', () => {
  assert.equal(grade(s => { s.body.position = { x: 0, y: 66, z: 0 }; }).tasks.nearGold, true);
  for (const p of [{ x: 2.00001, y: 64, z: 0 }, { x: 2, y: 64, z: 2 }, { x: 0, y: 67, z: 0 }]) {
    assert.equal(grade(s => { s.body.position = p; }).tasks.nearGold, false);
  }
  assert.equal(grade(s => { s.blocks[0].position.x = 1; }).tasks.nearGold, false);
  assert.equal(grade(s => { s.blocks[0].id = 'minecraft:gold_ore'; }).tasks.nearGold, false);
  assert.equal(grade(s => { s.blocks.shift(); }).tasks.nearGold, false);
});

test('logs aggregate actual recognized log stacks, not planks, wood or prose', () => {
  assert.equal(grade(s => { s.inventory[0].count = 3; }).tasks.logs, false);
  assert.equal(grade(s => {
    s.inventory = [{ slot: 0, id: 'minecraft:birch_log', count: 2 },
      { slot: 1, id: 'minecraft:stripped_oak_log', count: 2 }];
  }).tasks.logs, true);
  for (const id of ['minecraft:oak_planks', 'minecraft:oak_wood', 'minecraft:log', 'oak_log', 'minecraft:oak_log_fake']) {
    assert.equal(grade(s => { s.inventory[0].id = id; }).tasks.logs, false);
  }
  assert.equal(grade(s => { s.inventory = []; }).tasks.logs, false);
});

test('only a typed world block counts as table', () => {
  for (const id of ['minecraft:air', 'crafting_table', 'minecraft:crafting_table_fake']) {
    assert.equal(grade(s => { s.blocks[1].id = id; }).tasks.craftingTable, false);
  }
  assert.equal(grade(s => { s.blocks = []; }).tasks.craftingTable, false);
});

test('all malformed numeric fields fail closed, never coerce', () => {
  const invalid = [null, '2', true, {}, -Infinity, Infinity, NaN];
  for (const value of invalid) {
    closed(grade(s => { s.body.position.x = value; }));
    closed(grade(s => { s.blocks[1].position.y = value; }));
    closed(grade(s => { s.inventory[0].count = value; }));
    closed(grade(s => { s.inventory[0].slot = value; }));
  }
  for (const count of [-1, 0, 1.5, 65, Number.MAX_SAFE_INTEGER + 1]) {
    closed(grade(s => { s.inventory[0].count = count; }));
  }
  for (const slot of [-1, 0.5, 36]) closed(grade(s => { s.inventory[0].slot = slot; }));
  closed(grade(s => { s.body.position.x = 30_000_001; }));
  closed(grade(s => { s.body.position.y = 2049; }));
  closed(grade(s => { s.blocks[1].position.x = 0.5; }));
});

test('trusted config must be complete, finite, bounded and pin a positive N', () => {
  for (const field of Object.keys(config())) {
    const c = config(); delete c[field]; closed(grade(() => {}, c));
  }
  for (const value of [0, -1, 1.5, '4', null, NaN, Infinity, 2305]) {
    const c = config(); c.requiredLogs = value; closed(grade(() => {}, c));
  }
  for (const value of [NaN, Infinity, -1, '20000']) {
    const c = config(); c.nowMs = value; closed(grade(() => {}, c));
  }
  const c = config(); c.gold.x = Infinity; closed(grade(() => {}, c));
});

test('duplicates and malformed inventory/block entries invalidate whole snapshot', () => {
  closed(grade(s => { s.inventory.push({ ...s.inventory[0] }); }));
  closed(grade(s => { s.blocks.push(structuredClone(s.blocks[0])); }));
  for (const value of [null, [], {}, 'crafted', 1]) {
    closed(grade(s => { s.inventory[0] = value; }));
    closed(grade(s => { s.blocks[1] = value; }));
  }
});

test('byte and collection caps fail closed, with exact cap accepted', () => {
  closed(grade(s => { s.inventory = Array(37).fill(s.inventory[0]); }));
  closed(grade(s => { s.blocks = Array(513).fill(s.blocks[0]); }));
  const s = observation();
  const original = JSON.stringify(s);
  assert.equal(gradeTutorial(config(), original + ' '.repeat(LIMITS.bytes - original.length)).passed, true);
  closed(gradeTutorial(config(), original + ' '.repeat(LIMITS.bytes - original.length + 1)));
  closed(grade(s => { s.chat = '😀'.repeat(20_000); }));
  assert.equal(grade(s => {
    s.inventory = Array.from({ length: 36 }, (_, slot) => ({ slot, id: 'minecraft:oak_log', count: 64 }));
    while (s.blocks.length < 512) s.blocks.push({ position: { x: s.blocks.length + 10, y: 64, z: 0 }, id: 'minecraft:air' });
  }).passed, true);
});
