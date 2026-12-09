// Offline vanilla facts and advisory planning. No Connector, world I/O or actions.
import minecraftData from 'minecraft-data';
import snapshot from './data/recipes-1.21.8.json' with { type: 'json' };
import { planCraftChain } from '../minds/crafting/plan.js';

const data = minecraftData(snapshot.version);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const identifier = { type: 'string', pattern: '^(minecraft:)?[a-z][a-z0-9_]*$', maxLength: 128 };
const choices = { type: 'object', maxProperties: 64, propertyNames: identifier, additionalProperties: identifier };
export const recipeArgs = {
  type: 'object', additionalProperties: false,
  properties: { item: identifier, recipe: identifier, count: { type: 'integer', minimum: 1, maximum: 1_000_000 },
    mode: { type: 'string', enum: ['recipes', 'plan'], default: 'recipes' },
    recipe_choices: choices, ingredient_choices: choices },
  oneOf: [{ required: ['item'], not: { required: ['recipe'] } }, { required: ['recipe'], not: { required: ['item'] } }],
  allOf: [
    { if: { required: ['recipe'] }, then: { not: { anyOf: ['count', 'recipe_choices', 'ingredient_choices'].map(k => ({ required: [k] })).concat([{ properties: { mode: { const: 'plan' } }, required: ['mode'] }]) } } },
    { if: { anyOf: [{ required: ['recipe_choices'] }, { required: ['ingredient_choices'] }] }, then: { required: ['mode'], properties: { mode: { const: 'plan' } } } },
  ],
};
const name = s => s.startsWith('minecraft:') ? s : `minecraft:${s}`;
const validName = s => typeof s === 'string' && s.length <= 128 && /^(?:minecraft:)?[a-z][a-z0-9_]*$/.test(s);
const invalid = () => { throw Object.assign(new Error('invalid'), { code: 'invalid' }); };
const missing = () => { throw Object.assign(new Error('not_found'), { code: 'not_found' }); };
const stations = { crafting_shaped: 'crafting_table', crafting_shapeless: null,
  smelting: 'furnace', blasting: 'blast_furnace', smoking: 'smoker', campfire_cooking: 'campfire',
  stonecutting: 'stonecutter', smithing_transform: 'smithing_table', smithing_trim: 'smithing_table' };
const supported = new Set(['crafting_shaped', 'crafting_shapeless', 'smelting', 'stonecutting']);
const specialRecipes = Object.entries(snapshot.recipes).filter(([, r]) => !r.result).map(([id]) => id);
function ingredient(value, count = 1) {
  return { ingredient: value, count, alternatives: [...new Set((Array.isArray(value) ? value : [value])
    .flatMap(v => v.startsWith('#') ? snapshot.tags[v.slice(1)] : [v]))] };
}
function describe(id, r) {
  const type = r.type.slice(10), ingredients = [];
  if (type === 'crafting_shaped') {
    const counts = new Map();
    for (const row of r.pattern) for (const symbol of row) if (symbol !== ' ') {
      const key = r.key[symbol]; counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of counts) ingredients.push(ingredient(key, count));
  } else if (r.ingredients) {
    const counts = new Map();
    for (const key of r.ingredients) counts.set(key, (counts.get(key) ?? 0) + 1);
    for (const [key, count] of counts) ingredients.push(ingredient(key, count));
  } else for (const key of ['ingredient', 'input', 'material', 'template', 'base', 'addition']) {
    if (r[key]) ingredients.push({ ...ingredient(r[key]), role: key });
  }
  const smallGrid = type === 'crafting_shaped' && r.pattern.length <= 2 && r.pattern.every(row => row.length <= 2);
  const workstation = smallGrid ? null : type === 'crafting_shapeless' && r.ingredients.length > 4 ? 'crafting_table' : stations[type] ?? null;
  // Remainders and component transformations are queryable, not plain-stack plans.
  const remainders = ingredients.some(i => i.alternatives.some(item => /(?:milk|water|lava)_bucket|honey_bottle|dragon_breath/.test(item)));
  return { id, type, workstation, output: r.result ? { item: r.result.id, count: r.result.count ?? 1 } : null,
    ingredients, plannable: supported.has(type) && !remainders && !r.result?.components,
    ...(r.cookingtime ? { cooking_ticks: r.cookingtime, fuel: type === 'campfire_cooking' ? null : { item: 'minecraft:coal', count: 1, batches: 8, note: 'Coal smelts eight items, including in the faster blast furnace/smoker (which also burn fuel faster). Conservative fresh-fuel budget; other vanilla fuels exist.' } } : {}),
    definition: r };
}
const recipes = Object.entries(snapshot.recipes).map(([id, r]) => describe(id, r));
const byId = new Map(recipes.map(r => [r.id, r]));
const byOutput = new Map();
for (const r of recipes) if (r.output) {
  if (!byOutput.has(r.output.item)) byOutput.set(r.output.item, []);
  byOutput.get(r.output.item).push(r);
}
const eligible = new Map([...byOutput].map(([item, rs]) => [item, rs.filter(r => r.plannable)]));
const baseItems = new Set(['coal', 'raw_iron', 'raw_gold', 'raw_copper', 'diamond', 'emerald',
  'lapis_lazuli', 'redstone', 'wheat', 'melon_slice', 'slime_ball'].map(item => `minecraft:${item}`));
// A least-depth fixed point cannot choose a reversible compression cycle.
// Coal is externally supplied fuel, never recursively smelted using itself.
const rank = new Map(data.itemsArray.filter(i => !(eligible.get(`minecraft:${i.name}`)?.length) || baseItems.has(`minecraft:${i.name}`)).map(i => [`minecraft:${i.name}`, 0]));
const defaults = new Map();
const preferences = ['minecraft:oak_log', 'minecraft:oak_planks', 'minecraft:sand', 'minecraft:raw_iron', 'minecraft:raw_gold', 'minecraft:raw_copper'];
const compareItems = (a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity)
  || (preferences.includes(a) ? preferences.indexOf(a) : 100) - (preferences.includes(b) ? preferences.indexOf(b) : 100) || a.localeCompare(b);
for (let pass = 0; pass < 64; pass++) {
  let changed = false;
  for (const r of recipes) {
    if (!r.plannable || baseItems.has(r.output.item)) continue;
    const depths = r.ingredients.map(i => Math.min(...i.alternatives.map(a => rank.get(a) ?? Infinity)));
    const depth = 1 + Math.max(...depths);
    if (depth < (rank.get(r.output.item) ?? Infinity)) {
      rank.set(r.output.item, depth); defaults.set(r.output.item, r); changed = true;
    }
  }
  if (!changed) break;
}
// Common building chains should not default to recycling armor into nuggets or
// bamboo sticks. These are policy choices, never claims of minimum-cost search.
for (const id of ['stick', 'torch', 'iron_nugget', 'gold_nugget', 'iron_ingot_from_smelting_raw_iron',
  'gold_ingot_from_smelting_raw_gold', 'copper_ingot_from_smelting_raw_copper']) {
  const r = byId.get(`minecraft:${id}`);
  if (!r?.plannable) throw Error(`missing pinned preferred recipe: ${id}`);
  defaults.set(r.output.item, r);
}

function validate(p) {
  if (!object(p) || Object.keys(p).some(k => !Object.hasOwn(recipeArgs.properties, k)) || Boolean(p.item) === Boolean(p.recipe)) invalid();
  if (p.item !== undefined && !validName(p.item) || p.recipe !== undefined && !validName(p.recipe)) invalid();
  if (p.count !== undefined && (!Number.isSafeInteger(p.count) || p.count < 1 || p.count > 1_000_000)) invalid();
  if (p.mode !== undefined && !['recipes', 'plan'].includes(p.mode)) invalid();
  for (const field of ['recipe_choices', 'ingredient_choices']) if (p[field] !== undefined) {
    if (!object(p[field]) || Object.keys(p[field]).length > 64 || Object.entries(p[field]).some(([k, v]) => !validName(k) || !validName(v))) invalid();
    const canonical = Object.keys(p[field]).map(name);
    if (new Set(canonical).size !== canonical.length) invalid();
  }
  if (p.recipe !== undefined && (p.mode === 'plan' || p.count !== undefined || p.recipe_choices !== undefined || p.ingredient_choices !== undefined)) invalid();
  if (p.mode !== 'plan' && (p.recipe_choices !== undefined || p.ingredient_choices !== undefined)) invalid();
}
function makePlan(item, count, p) {
  const selected = new Map(), visiting = new Set();
  const recipeChoices = new Map(Object.entries(p.recipe_choices ?? {}).map(([k, v]) => [name(k), name(v)]));
  const ingredientChoices = new Map(Object.entries(p.ingredient_choices ?? {}).map(([k, v]) => [name(k), name(v)]));
  for (const [output, id] of recipeChoices) if (byId.get(id)?.output?.item !== output || !byId.get(id).plannable) invalid();
  for (const [tag, choice] of ingredientChoices) if (!snapshot.tags[tag]?.includes(choice)) invalid();
  const blocked = blocker => ({ status: 'blocked', steps: [], blocker });
  let failure;
  function visit(output, path = []) {
    if (visiting.has(output)) { failure = { code: 'recipe_cycle', item: output, path: [...path, output] }; return; }
    if (selected.has(output) || failure) return;
    if (path.length >= 64 || selected.size >= 256) { failure = { code: 'bound_exceeded', bound: 'graph' }; return; }
    if (baseItems.has(output) && !recipeChoices.has(output)) return;
    const r = recipeChoices.has(output) ? byId.get(recipeChoices.get(output)) : defaults.get(output);
    if (!r) {
      if (byOutput.has(output)) failure = { code: 'unsupported_or_cyclic_recipe', item: output };
      return;
    }
    visiting.add(output);
    const ingredients = r.ingredients.map(i => {
      const chosen = typeof i.ingredient === 'string' && i.ingredient.startsWith('#') ? ingredientChoices.get(i.ingredient.slice(1)) : undefined;
      return { item: chosen ?? [...i.alternatives].sort(compareItems)[0], count: i.count };
    });
    const kind = r.type === 'smelting' ? 'smelt' : r.type === 'stonecutting' ? 'stonecut' : 'craft';
    const recipe = { id: r.id, output: r.output, ingredients, workstation: r.workstation, kind,
      ...(kind === 'smelt' ? { fuel: { item: 'minecraft:coal', count: 1, batches: 8 } } : {}) };
    selected.set(output, recipe);
    for (const i of ingredients) visit(i.item, [...path, output]);
    visiting.delete(output);
  }
  visit(item);
  if (failure) return blocked(failure);
  const workstations = [...new Set([...selected.values()].map(r => r.workstation).filter(Boolean))].sort();
  const inventory = [];
  const goal = { item, count };
  // Ask the existing conserving planner for each shortage. No partial prefixes
  // escape; the final run uses only these explicit hypothetical base materials.
  for (let attempt = 0; attempt < 1024; attempt++) {
    const result = planCraftChain({ goal, inventory, recipes: [...selected.values()],
      workstations: workstations.map(type => ({ id: `required:${type}`, type, authorized: true, inClaim: true })) });
    if (result.status === 'ready') return { status: 'planned', steps: result.steps, blocker: null,
      base_materials: inventory.map(({ item, count }) => ({ item, count })), workstations,
      assumptions: 'From-scratch advisory quantities only. Base materials, fuel and existing authorized workstations are hypothetical, not observed or granted. No mining, workstation construction, inventory/capacity checks or actions. Fresh fuel per smelt step; no global optimum or alternate-recipe search.' };
    const b = result.blocker;
    if (!['missing_material', 'missing_fuel'].includes(b.code)) return blocked(b);
    const stock = inventory.find(i => i.item === b.item);
    if (stock) stock.count += b.missing;
    else inventory.push({ slot: inventory.length, item: b.item, count: b.missing });
  }
  return blocked({ code: 'bound_exceeded', bound: 'materials' });
}

export function queryRecipe(p) {
  validate(p);
  const common = { version: snapshot.version, source: snapshot.source, advisory: true };
  if (p.recipe !== undefined) {
    const r = byId.get(name(p.recipe)); if (!r) missing();
    return structuredClone({ ...common, recipes: [r] });
  }
  const item = name(p.item);
  if (!Object.hasOwn(data.itemsByName, item.slice(10))) missing();
  const rs = byOutput.get(item) ?? [];
  const value = { ...common, item, count: p.count ?? 1, recipes: rs,
    special_recipes: specialRecipes,
    coverage: 'Vanilla 1.21.8 data only; server data packs may differ. Empty recipes means no fixed-output recipe, not necessarily unobtainable. Dynamic/component recipes are queryable by recipe ID; their exact outputs and prerequisites require native rules, not plain-stack planning.' };
  if (p.mode === 'plan') value.plan = makePlan(item, p.count ?? 1, p);
  return structuredClone(value);
}
