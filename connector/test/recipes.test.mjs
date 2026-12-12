import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import snapshot from '../data/recipes-1.21.8.json' with { type: 'json' };
import { queryRecipe, recipeArgs } from '../recipes.mjs';
import { registration } from '../capability-catalog.mjs';
import Ajv from '../../driver/node_modules/ajv/dist/2020.js';
import { planCraftChain } from '../../minds/crafting/plan.js';

const full = s => `minecraft:${s}`;
const recipe = (item, id = item) => queryRecipe({ item }).recipes.find(r => r.id === full(id));
const plan = (item, count = 1, extra = {}) => queryRecipe({ item, count, mode: 'plan', ...extra }).plan;
const materials = p => Object.fromEntries(p.base_materials.map(i => [i.item.slice(10), i.count]));

test('pinned graph covers every vanilla recipe and resolves all ingredient alternatives against minecraft-data', () => {
  const data = minecraftData('1.21.8');
  assert.equal(snapshot.version, '1.21.8');
  assert.match(snapshot.source, /89c7054bcae0bcb1640d7c4a1462c69995f83b34$/);
  assert.equal(Object.keys(snapshot.recipes).length, 1407);
  assert.equal(Object.keys(snapshot.tags).length, 37);
  for (const [id, definition] of Object.entries(snapshot.recipes)) {
    const r = queryRecipe({ recipe: id }).recipes[0];
    assert.deepEqual(r.definition, definition, id);
    if (r.output) assert.ok(Object.hasOwn(data.itemsByName, r.output.item.slice(10)), id);
    for (const i of r.ingredients) {
      assert.ok(i.count > 0 && i.alternatives.length > 0, id);
      for (const member of i.alternatives) assert.ok(Object.hasOwn(data.itemsByName, member.slice(10)), `${id}: ${member}`);
    }
  }
});

test('architectural recipes retain exact yields, table requirements, grids and tag membership', () => {
  for (const [item, count, station] of [
    ['stone_bricks', 4, null], ['oak_planks', 4, null], ['spruce_stairs', 4, 'crafting_table'],
    ['glass_pane', 16, 'crafting_table'], ['lantern', 1, 'crafting_table'],
    ['oak_door', 3, 'crafting_table'], ['oak_fence', 3, 'crafting_table'],
  ]) {
    const r = recipe(item);
    assert.deepEqual(r.output, { item: full(item), count });
    assert.equal(r.workstation, station, item);
  }
  assert.deepEqual(recipe('oak_fence').ingredients.map(i => [i.alternatives, i.count]), [
    [[full('oak_planks')], 4], [[full('stick')], 2],
  ]);
  assert.ok(recipe('oak_planks').ingredients[0].alternatives.includes(full('stripped_oak_log')));
  assert.deepEqual(recipe('stone_bricks').definition.pattern, ['##', '##']);
  assert.ok(recipe('quartz_stairs').ingredients[0].alternatives.includes(full('quartz_pillar')));
  assert.equal(queryRecipe({ item: 'netherite_pickaxe' }).recipes[0].workstation, 'smithing_table');
});

test('smelting, blasting, smoking, campfire and stonecutting prerequisites are not conflated', () => {
  const glass = recipe('glass');
  assert.equal(glass.type, 'smelting');
  assert.equal(glass.cooking_ticks, 200);
  assert.deepEqual(glass.ingredients[0].alternatives, [full('red_sand'), full('sand')]);
  assert.deepEqual([glass.fuel.count, glass.fuel.batches], [1, 8]);
  for (const [id, type, station] of [
    ['iron_ingot_from_blasting_raw_iron', 'blasting', 'blast_furnace'],
    ['cooked_beef_from_smoking', 'smoking', 'smoker'],
    ['cooked_beef_from_campfire_cooking', 'campfire_cooking', 'campfire'],
    ['stone_brick_stairs_from_stone_stonecutting', 'stonecutting', 'stonecutter'],
  ]) {
    const r = queryRecipe({ recipe: id }).recipes[0];
    assert.equal(r.type, type); assert.equal(r.workstation, station);
    if (type === 'campfire_cooking') assert.equal(r.fuel, null);
    else if (type !== 'stonecutting') assert.equal(r.fuel.batches, 8);
  }
});

test('from-scratch plans round batches and return conserving dependency-ordered chains, not world success', () => {
  const p = plan('glass_pane', 17);
  assert.equal(p.status, 'planned');
  assert.deepEqual(materials(p), { sand: 12, coal: 2 });
  assert.deepEqual(p.steps.map(s => [s.kind, s.item, s.count]), [
    ['smelt', full('glass'), 12], ['craft', full('glass_pane'), 32],
  ]);
  assert.deepEqual(p.workstations, ['crafting_table', 'furnace']);
  assert.match(p.assumptions, /hypothetical, not observed or granted/);
  assert.deepEqual(materials(plan('spruce_stairs', 12)), { spruce_log: 5 });
  assert.deepEqual(materials(plan('oak_fence', 12)), { oak_log: 5 });
  assert.deepEqual(materials(plan('lantern', 12)), { raw_iron: 11, coal: 5, oak_log: 1 });
  for (const item of ['stone_bricks', 'oak_planks', 'spruce_stairs', 'glass_pane', 'lantern', 'oak_door', 'oak_fence']) {
    const p = plan(item, 13);
    assert.equal(p.status, 'planned', item);
    // Independently account every source lot consumed by the emitted plan.
    const lots = new Map(p.base_materials.map((i, slot) => [`inventory:${slot}:${i.item}`, i.count]));
    for (const [index, step] of p.steps.entries()) {
      for (const input of [...step.inputs, ...step.fuel]) {
        const source = input.source;
        assert.ok(source.kind !== 'step' || source.step < index, item);
        const key = `${source.kind}:${source.slot ?? source.step}:${input.item}`;
        assert.ok(lots.get(key) >= input.count, `${item}: overspent ${key}`);
        lots.set(key, lots.get(key) - input.count);
      }
      lots.set(`step:${index}:${step.item}`, step.count);
    }
    assert.ok([...lots].filter(([key]) => key.endsWith(`:${full(item)}`)).reduce((n, [, count]) => n + count, 0) >= 13);
  }
});

test('explicit alternate recipes and tag choices are deterministic and cycle-safe', () => {
  const p = plan('stone_brick_stairs', 7, { recipe_choices: { stone_brick_stairs: 'stone_brick_stairs_from_stone_stonecutting' } });
  assert.equal(p.status, 'planned');
  assert.deepEqual(p.steps.map(s => s.kind), ['smelt', 'stonecut']);
  assert.deepEqual(materials(p), { cobblestone: 7, coal: 1 });
  assert.deepEqual(p.workstations, ['furnace', 'stonecutter']);
  assert.deepEqual(materials(plan('glass_pane', 1, { ingredient_choices: { smelts_to_glass: 'red_sand' } })), { red_sand: 6, coal: 1 });
  const cyclic = plan('iron_ingot', 1, { recipe_choices: { iron_ingot: 'iron_ingot_from_iron_block' } });
  assert.equal(cyclic.status, 'blocked'); assert.equal(cyclic.blocker.code, 'recipe_cycle');
  assert.deepEqual(cyclic.steps, []);
  const args = { item: 'oak_planks', mode: 'plan', ingredient_choices: { oak_logs: 'stripped_oak_log' } };
  Object.freeze(args.ingredient_choices); Object.freeze(args);
  const before = JSON.stringify(args), a = queryRecipe(args);
  assert.deepEqual(a, queryRecipe(args)); assert.equal(JSON.stringify(args), before);
  a.recipes[0].ingredients[0].alternatives.length = 0;
  assert.ok(queryRecipe(args).recipes[0].ingredients[0].alternatives.length > 0);
});

test('dynamic and remainder-bearing recipes are honest about plain-stack planning limitations', () => {
  assert.equal(recipe('cake').plannable, false);
  const p = plan('cake');
  assert.equal(p.status, 'blocked'); assert.deepEqual(p.steps, []);
  assert.equal(queryRecipe({ recipe: 'armor_dye' }).recipes[0].output, null);
  const componentRecipes = Object.entries(snapshot.recipes).filter(([, r]) => r.result?.components);
  assert.equal(componentRecipes.length, 16);
  for (const [id, definition] of componentRecipes) {
    const r = queryRecipe({ recipe: id }).recipes[0];
    assert.deepEqual(r.definition.result.components, definition.result.components);
    assert.equal(r.plannable, false, id);
    const p = plan(definition.result.id);
    assert.equal(p.status, 'blocked', id);
    assert.deepEqual(p.steps, [], id);
    assert.equal(p.blocker.code, 'unsupported_or_cyclic_recipe', id);
  }
  const dirt = queryRecipe({ item: 'dirt', mode: 'plan' });
  assert.equal(dirt.recipes.length, 0); assert.deepEqual(materials(dirt.plan), { dirt: 1 });
  assert.match(dirt.coverage, /not necessarily unobtainable/);
  assert.ok(dirt.special_recipes.includes(full('armor_dye')));
  assert.equal(plan('oak_door', 1_000_000).status, 'blocked', 'rounded output exceeds planner quantity cap');
});

test('published schema matches structural validation and invalid requests fail without fallback', () => {
  const valid = new Ajv({ strict: false }).compile(recipeArgs);
  for (const p of [{ item: 'oak_planks' }, { item: 'minecraft:glass', count: 9, mode: 'plan' },
    { recipe: 'armor_dye' }, { item: 'glass', mode: 'plan', ingredient_choices: { smelts_to_glass: 'sand' } }]) {
    assert.equal(valid(p), true, JSON.stringify(p)); assert.doesNotThrow(() => queryRecipe(p));
  }
  for (const p of [undefined, null, [], {}, { item: 'Glass' }, { item: 'mod:glass' },
    { item: 'minecraft:minecraft:glass' }, { item: '../glass' }, { item: 'x'.repeat(129) },
    { item: 'glass', count: 0 }, { item: 'glass', count: 1.5 }, { item: 'glass', count: 1_000_001 },
    { item: 'glass', count: '1' }, { item: 'glass', mode: 'execute' }, { item: 'glass', body: 'h_forged' },
    { item: 'glass', recipe: 'glass' }, { recipe: 'glass', mode: 'plan' }, { recipe: 'glass', count: 2 },
    { item: 'glass', recipe_choices: {} }, { item: 'glass', mode: 'plan', recipe_choices: [] },
    { item: 'glass', mode: 'plan', ingredient_choices: { '#smelts_to_glass': 'sand' } },
    { item: 'glass', mode: 'plan', recipe_choices: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`a_${i}`, 'glass'])) },
  ]) {
    assert.equal(valid(p), false, JSON.stringify(p));
    assert.throws(() => queryRecipe(p), { code: 'invalid' }, JSON.stringify(p));
  }
  for (const p of [
    { item: 'glass', mode: 'plan', recipe_choices: { glass: 'oak_planks' } },
    { item: 'glass', mode: 'plan', ingredient_choices: { smelts_to_glass: 'oak_log' } },
    { item: 'glass', mode: 'plan', recipe_choices: { glass: 'glass', 'minecraft:glass': 'glass' } },
  ]) assert.throws(() => queryRecipe(p), { code: 'invalid' });
  assert.throws(() => queryRecipe({ item: 'not_a_vanilla_item' }), { code: 'not_found' });
  assert.throws(() => queryRecipe({ recipe: 'not_a_recipe' }), { code: 'not_found' });
  assert.deepEqual(queryRecipe({ item: 'glass' }), queryRecipe({ item: 'minecraft:glass' }));
});

test('stonecut extension preserves planner station authorization, fuel rejection and bounds', () => {
  const args = { goal: { item: 'slab', count: 3 }, inventory: [{ slot: 0, item: 'stone', count: 2 }],
    recipes: [{ id: 'cut', output: { item: 'slab', count: 2 }, ingredients: [{ item: 'stone', count: 1 }], kind: 'stonecut', workstation: 'stonecutter' }],
    workstations: [{ id: 'cutter', type: 'stonecutter', authorized: true, inClaim: true }] };
  const p = planCraftChain(args);
  assert.equal(p.status, 'ready'); assert.equal(p.steps[0].count, 4); assert.equal(p.steps[0].batches, 2);
  assert.deepEqual(p.steps[0].fuel, []);
  for (const field of ['authorized', 'inClaim']) {
    const altered = structuredClone(args); altered.workstations[0][field] = false;
    assert.equal(planCraftChain(altered).blocker.code, 'missing_workstation');
  }
  const altered = structuredClone(args); altered.recipes[0].fuel = { item: 'coal', count: 1, batches: 8 };
  assert.equal(planCraftChain(altered).blocker.code, 'invalid_input');
});

test('hello teaches the local read-only sensor and survival versus creative architectural palette', () => {
  const hello = registration({ routes: new Map() });
  const sensor = hello.sensors.find(s => s.name === 'mc_recipe');
  assert.deepEqual(sensor.pull.args, recipeArgs); assert.equal(sensor.subscribe, undefined);
  assert.equal(hello.actuators.some(a => a.name === 'mc_recipe'), false);
  for (const material of ['stone_bricks', 'oak_planks', 'spruce_stairs', 'glass_pane', 'lantern', 'oak_door', 'oak_fence']) assert.ok(hello.guide.includes(material));
  assert.match(hello.guide, /creative.*place the final block/);
  assert.match(hello.guide, /Creative does not bypass claim/);
  assert.match(sensor.description, /No body is needed/);
  assert.match(sensor.description, /No body is needed, no world query\/action is sent/);
});
