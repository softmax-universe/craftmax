import test from 'node:test';
import assert from 'node:assert/strict';
import { planCraftChain } from '../crafting/plan.js';

const stack = (item, count, slot = 0, extra = {}) => ({ slot, item, count, ...extra });
const station = (type = 'crafting_table', extra = {}) => ({ id: type, type,
  authorized: true, inClaim: true, ...extra });
const chest = (stacks, extra = {}) => ({ id: 'supply', authorized: true, inClaim: true, stacks, ...extra });
const recipe = (item, ingredients, count = 1) => ({ id: item, kind: 'craft',
  workstation: null, output: { item, count }, ingredients });
const ingredient = (item, count = 1) => ({ item, count });
const goal = (item, count = 1) => ({ item, count });

// Independently check every source reference/count: a type-only plan could consume
// the wrong slot, double-spend shared stock, or spend output before its producer.
function checkConservation(input, result) {
  assert.equal(result.status, 'ready');
  const lots = new Map();
  const key = source => JSON.stringify(source);
  for (const s of input.inventory ?? []) {
    if (Object.keys(s).every(k => ['slot', 'item', 'count'].includes(k))) {
      lots.set(key({ kind: 'inventory', slot: s.slot }), { ...s });
    }
  }
  const chestLots = new Map();
  for (const c of input.chests ?? []) {
    if (!c.authorized || !c.inClaim) continue;
    for (const s of c.stacks) {
      if (Object.keys(s).every(k => ['slot', 'item', 'count'].includes(k))) {
        chestLots.set(`${c.id}:${s.slot}`, { ...s });
      }
    }
  }
  function consume(lot, item, count) {
    assert.ok(lot, 'source must exist and be plain');
    assert.equal(lot.item, item);
    assert.ok(lot.count >= count, 'source cannot be double-spent');
    lot.count -= count;
  }
  for (const [i, step] of result.steps.entries()) {
    if (step.kind === 'take') consume(chestLots.get(`${step.chest}:${step.slot}`), step.item, step.count);
    else for (const a of [...step.inputs, ...step.fuel]) consume(lots.get(key(a.source)), a.item, a.count);
    lots.set(key({ kind: 'step', step: i }), { item: step.item, count: step.count });
  }
  const available = [...lots.values()].filter(l => l.item === input.goal.item).reduce((n, l) => n + l.count, 0);
  assert.ok(available >= input.goal.count, 'original goal must remain available');
}

test('recursive wooden pickaxe reserves shared planks and retains surplus', () => {
  const input = { goal: goal('wooden_pickaxe'), inventory: [stack('oak_log', 2)], workstations: [station()] };
  const result = planCraftChain(input);
  checkConservation(input, result);
  assert.equal(result.goal, input.goal);
  assert.deepEqual(result.steps.map(s => [s.recipe, s.count]),
    [['oak_planks', 4], ['oak_planks', 4], ['stick', 4], ['wooden_pickaxe', 1]]);
  assert.equal(result.steps[3].inputs[0].count, 3);
  assert.equal(result.steps[2].inputs.reduce((n, a) => n + a.count, 0), 2);
});

test('goal quantities round batches and existing outputs reduce work', () => {
  const input = { goal: goal('stick', 9), inventory: [stack('stick', 1), stack('oak_log', 1, 1)] };
  const result = planCraftChain(input);
  checkConservation(input, result);
  assert.deepEqual(result.steps.map(s => [s.recipe, s.batches, s.count]), [['oak_planks', 1, 4], ['stick', 2, 8]]);
  assert.deepEqual(planCraftChain({ goal: goal('stick', 3), inventory: [stack('stick', 3)] }).steps, []);
});

test('concrete chest takes retain chest and plain slot identities', () => {
  const input = { goal: goal('stick'), inventory: [stack('oak_log', 64, 0, { name: 'Keepsake' })],
    chests: [chest([stack('oak_log', 2, 4, { nbt: {} }), stack('oak_log', 1, 8)])] };
  const result = planCraftChain(input);
  checkConservation(input, result);
  assert.deepEqual(result.steps[0], { kind: 'take', chest: 'supply', slot: 8, item: 'oak_log', count: 1 });
});

test('iron chain includes raw iron, a furnace, coal and a table', () => {
  const input = { goal: goal('iron_pickaxe'), inventory: [stack('oak_log', 1), stack('raw_iron', 3, 1)],
    chests: [chest([stack('coal', 1, 2)])], workstations: [station(), station('furnace')] };
  const result = planCraftChain(input);
  checkConservation(input, result);
  const smelt = result.steps.find(s => s.kind === 'smelt');
  assert.equal(smelt.count, 3);
  assert.equal(smelt.workstation, 'furnace');
  assert.equal(smelt.fuel[0].count, 1);
  assert.equal(result.steps.at(-1).workstation, 'crafting_table');
});

test('smelt fuel is rounded per operation, not one coal per ingot', () => {
  for (const [count, coal] of [[8, 1], [9, 2]]) {
    const input = { goal: goal('iron_ingot', count), inventory: [stack('raw_iron', count), stack('coal', coal, 1)],
      workstations: [station('furnace')] };
    const result = planCraftChain(input);
    checkConservation(input, result);
    assert.equal(result.steps[0].fuel[0].count, coal);
  }
});

test('shortages retain original goal, exact missing leaf and no partial steps', () => {
  const input = { goal: goal('wooden_pickaxe'), inventory: [stack('oak_log', 1)], workstations: [station()] };
  const result = planCraftChain(input);
  assert.equal(result.status, 'blocked');
  assert.equal(result.goal, input.goal);
  assert.deepEqual(result.steps, []);
  assert.deepEqual(result.blocker, { code: 'missing_material', item: 'oak_log', missing: 1,
    required: 1, protected: 0, path: ['wooden_pickaxe', 'stick', 'oak_planks', 'oak_log'] });
});

test('missing fuel and raw iron are distinguishable concrete blockers', () => {
  const base = { goal: goal('iron_ingot', 3), workstations: [station('furnace')] };
  assert.equal(planCraftChain(base).blocker.item, 'raw_iron');
  const result = planCraftChain({ ...base, inventory: [stack('raw_iron', 3)] });
  assert.equal(result.blocker.code, 'missing_fuel');
  assert.equal(result.blocker.item, 'coal');
  assert.equal(result.blocker.missing, 1);
});

test('table/furnace require explicit true authorization AND in-claim evidence', () => {
  for (const type of ['crafting_table', 'furnace']) {
    for (const extra of [{ authorized: false }, { authorized: undefined }, { authorized: 'true' },
      { inClaim: false }, { inClaim: undefined }, { inClaim: 1 }]) {
      const result = planCraftChain({ goal: goal(type === 'furnace' ? 'iron_ingot' : 'wooden_pickaxe'),
        workstations: [station(type, extra)] });
      assert.equal(result.blocker.code, 'missing_workstation');
      assert.equal(result.blocker.type, type);
    }
  }
  assert.equal(planCraftChain({ goal: goal('wooden_pickaxe'), workstations: [station('furnace')] }).blocker.type,
    'crafting_table');
});

test('untrusted/foreign chests never contribute stock', () => {
  for (const extra of [{ authorized: false }, { inClaim: false }, { authorized: undefined }, { inClaim: 'true' }]) {
    const result = planCraftChain({ goal: goal('oak_log'), chests: [chest([stack('oak_log', 5)], extra)] });
    assert.equal(result.blocker.missing, 1);
    assert.deepEqual(result.steps, []);
  }
});

test('all extra metadata fails closed, even empty metadata and false flags', () => {
  for (const metadata of [{ name: 'Named' }, { displayName: 'Named' }, { enchantments: [] },
    { components: {} }, { nbt: null }, { NBT: {} }, { protected: false }, { metadata: 0 }, { unknown: true }]) {
    for (const useChest of [false, true]) {
      const s = stack('oak_log', 64, 0, metadata);
      const result = planCraftChain({ goal: goal('oak_log'),
        ...(useChest ? { chests: [chest([s])] } : { inventory: [s] }) });
      assert.equal(result.status, 'blocked');
      assert.equal(result.blocker.protected, 64);
    }
  }
});

test('plain and protected same-type inventory stacks never get merged', () => {
  const input = { goal: goal('stick', 4), inventory: [stack('oak_planks', 30, 0, { enchantments: ['x'] }),
    stack('oak_planks', 2, 1)] };
  const result = planCraftChain(input);
  checkConservation(input, result);
  assert.deepEqual(result.steps[0].inputs, [{ item: 'oak_planks', count: 2,
    source: { kind: 'inventory', slot: 1 } }]);
  assert.equal(planCraftChain({ ...input, goal: goal('stick', 8) }).status, 'blocked');
});

test('custom recipes share surplus, reserve parent inputs and cannot double-spend', () => {
  const recipes = [recipe('bundle', [ingredient('plank'), ingredient('handle')]),
    recipe('plank', [ingredient('log')], 4), recipe('handle', [ingredient('plank', 2)])];
  const input = { goal: goal('bundle'), inventory: [stack('log', 1)], recipes };
  const result = planCraftChain(input);
  checkConservation(input, result);
  assert.deepEqual(result.steps.map(s => s.recipe), ['plank', 'handle', 'bundle']);
  const scarce = { ...input, recipes: [recipes[0], recipes[1], recipe('handle', [ingredient('plank', 4)])] };
  assert.equal(planCraftChain(scarce).blocker.item, 'log');
});

test('trusted smelting recursively resolves fuel without sharing spent ingredients', () => {
  const recipes = [recipe('pellet', [ingredient('wood')]), {
    id: 'smelt', kind: 'smelt', output: ingredient('metal'), ingredients: [ingredient('ore')],
    workstation: 'furnace', fuel: { item: 'pellet', count: 1, batches: 2 },
  }];
  const input = { goal: goal('metal', 3), recipes, workstations: [station('furnace')],
    inventory: [stack('ore', 3), stack('wood', 2, 1)] };
  const result = planCraftChain(input);
  checkConservation(input, result);
  assert.deepEqual(result.steps.map(s => s.recipe), ['pellet', 'smelt']);
  assert.equal(result.steps[1].fuel[0].count, 2);
  const sameMaterial = [{ ...recipes[1], ingredients: [ingredient('pellet')] }];
  assert.equal(planCraftChain({ ...input, recipes: sameMaterial,
    inventory: [stack('pellet', 3)] }).blocker.code, 'missing_fuel');
  assert.equal(planCraftChain({ ...input, inventory: [stack('ore', 3),
    stack('pellet', 2, 1, { components: {} })] }).blocker.item, 'wood');
});

test('total observed stack bound includes inaccessible sources', () => {
  const stacks = Array.from({ length: 1024 }, (_, i) => stack('a', 1, i));
  const result = planCraftChain({ goal: goal('a'), inventory: stacks,
    chests: [chest([stack('a', 1)], { authorized: false })] });
  assert.equal(result.blocker.code, 'bound_exceeded');
  assert.equal(result.blocker.bound, 'stacks');
});

test('cycles stop with path; existing stock can satisfy a cyclic ingredient', () => {
  const recipes = [recipe('a', [ingredient('b')]), recipe('b', [ingredient('a')])];
  const blocked = planCraftChain({ goal: goal('a'), recipes });
  assert.deepEqual(blocked.blocker, { code: 'recipe_cycle', item: 'a', path: ['a', 'b', 'a'] });
  checkConservation({ goal: goal('a'), inventory: [stack('b', 1)], recipes },
    planCraftChain({ goal: goal('a'), inventory: [stack('b', 1)], recipes }));
});

test('depth, step and multiplied quantity bounds fail closed', () => {
  const deep = Array.from({ length: 70 }, (_, i) => recipe(`i${i}`, [ingredient(`i${i + 1}`)]));
  assert.equal(planCraftChain({ goal: goal('i0'), recipes: deep }).blocker.bound, 'depth');
  const input = { goal: goal('a'), chests: [chest(Array.from({ length: 257 }, (_, i) => stack('a', 1, i)))] };
  assert.equal(planCraftChain({ ...input, goal: goal('a', 257) }).blocker.bound, 'steps');
  assert.equal(planCraftChain({ goal: goal('a', 1_000_000),
    recipes: [recipe('a', [ingredient('b', 2)])] }).blocker.bound, 'quantity');
});

test('invalid schemas, ambiguity, sparse inputs and nonpositive counts are rejected', () => {
  const invalid = [
    { goal: goal('stick', 0) }, { goal: goal('stick', 0.5) }, { goal: goal('stick', Infinity) },
    { goal: { ...goal('stick'), nbt: {} } }, { inventory: [stack('oak_log', -1)] },
    { inventory: [stack('oak_log', 1), stack('coal', 1)] }, { inventory: Array(1) },
    { recipes: [recipe('a', [ingredient('b')]), recipe('a', [ingredient('c')])] },
    { recipes: [recipe('a', [])] }, { recipes: [{ ...recipe('a', [ingredient('b')]), kind: 'magic' }] },
    { recipes: [{ ...recipe('a', [ingredient('b')]), extra: true }] },
  ];
  for (const bad of invalid) assert.equal(planCraftChain({ goal: goal('stick'), ...bad }).blocker.code, 'invalid_input');
});

test('pure deterministic, frozen snapshots are untouched and identifiers stay exact', () => {
  const input = { goal: goal('stick'), inventory: [stack('oak_log', 1)] };
  const before = JSON.stringify(input);
  Object.freeze(input.goal); Object.freeze(input.inventory[0]); Object.freeze(input.inventory); Object.freeze(input);
  assert.deepEqual(planCraftChain(input), planCraftChain(input));
  assert.equal(JSON.stringify(input), before);
  assert.equal(planCraftChain({ goal: goal('minecraft:stick'), inventory: [stack('stick', 4)] }).blocker.item,
    'minecraft:oak_log');
  const qualified=planCraftChain({goal:goal('minecraft:stick'),inventory:[stack('minecraft:oak_log',1)]});
  assert.equal(qualified.status,'ready');
  assert.equal(qualified.steps.at(-1).item,'minecraft:stick');
  assert.equal(planCraftChain({ goal: goal('stick'), recipes: [] }).blocker.code, 'missing_material');
});
