// Pure reference planning only: these steps are not wire actions.
const LIMIT = 1_000_000;
const MAX_ENTRIES = 1024;
const MAX_DEPTH = 64;
const MAX_STEPS = 256;
const itemName = value => typeof value === 'string' &&
  /^(?:minecraft:)?[a-z][a-z0-9_]*$/.test(value) && value.length <= 128;
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= LIMIT;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).every(k => keys.includes(k));
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
// No normalization: namespaced and bare item identifiers are distinct.
const DEFAULT_RECIPES = [
  { id: 'oak_planks', output: { item: 'oak_planks', count: 4 },
    ingredients: [{ item: 'oak_log', count: 1 }], workstation: null, kind: 'craft' },
  { id: 'stick', output: { item: 'stick', count: 4 },
    ingredients: [{ item: 'oak_planks', count: 2 }], workstation: null, kind: 'craft' },
  { id: 'wooden_pickaxe', output: { item: 'wooden_pickaxe', count: 1 },
    ingredients: [{ item: 'oak_planks', count: 3 }, { item: 'stick', count: 2 }],
    workstation: 'crafting_table', kind: 'craft' },
  { id: 'iron_ingot', output: { item: 'iron_ingot', count: 1 },
    ingredients: [{ item: 'raw_iron', count: 1 }], workstation: 'furnace', kind: 'smelt',
    fuel: { item: 'coal', count: 1, batches: 8 } },
  { id: 'iron_pickaxe', output: { item: 'iron_pickaxe', count: 1 },
    ingredients: [{ item: 'iron_ingot', count: 3 }, { item: 'stick', count: 2 }],
    workstation: 'crafting_table', kind: 'craft' },
];

class Blocked extends Error {
  constructor(blocker) { super(blocker.code); this.blocker = blocker; }
}
const fail = blocker => { throw new Blocked(blocker); };
function check(ok, field) {
  if (!ok) fail({ code: 'invalid_input', field });
}
function list(value, field) {
  check(Array.isArray(value) && value.length <= MAX_ENTRIES, field);
  // Reject sparse arrays rather than silently ignoring unobserved entries.
  check(Array.from({ length: value.length }, (_, i) => Object.hasOwn(value, i)).every(Boolean), field);
}
function amount(value, field) {
  check(exact(value, ['item', 'count']) && itemName(value.item) && positive(value.count), field);
}
function bounded(n, field) {
  if (!positive(n)) fail({ code: 'bound_exceeded', bound: 'quantity', field, limit: LIMIT });
  return n;
}

/** See README.md for the deliberately narrow trusted snapshot schema. */
export function planCraftChain({ goal, inventory = [], chests = [], workstations = [],
  recipes = [...DEFAULT_RECIPES, ...DEFAULT_RECIPES.map(r => ({...r, id: `minecraft:${r.id}`,
    output: {...r.output, item: `minecraft:${r.output.item}`},
    ingredients: r.ingredients.map(i => ({...i,item:`minecraft:${i.item}`})),
    ...(r.fuel ? {fuel:{...r.fuel,item:`minecraft:${r.fuel.item}`}} : {})}))] } = {}) {
  try {
    amount(goal, 'goal');
    list(inventory, 'inventory');
    list(chests, 'chests');
    list(workstations, 'workstations');
    list(recipes, 'recipes');
    const catalog = new Map();
    const recipeIds = new Set();
    for (const [i, r] of recipes.entries()) {
      const field = `recipes[${i}]`;
      check(exact(r, ['id', 'output', 'ingredients', 'workstation', 'kind', 'fuel']) &&
        id(r.id) && !recipeIds.has(r.id), field);
      recipeIds.add(r.id);
      amount(r.output, `${field}.output`);
      check(!catalog.has(r.output.item), `${field}.output.item`);
      list(r.ingredients, `${field}.ingredients`);
      check(r.ingredients.length > 0, `${field}.ingredients`);
      r.ingredients.forEach((v, j) => amount(v, `${field}.ingredients[${j}]`));
      check((r.kind === 'craft' && [null, 'crafting_table'].includes(r.workstation) &&
        !Object.hasOwn(r, 'fuel')) || (r.kind === 'smelt' && r.workstation === 'furnace') ||
        (r.kind === 'stonecut' && r.workstation === 'stonecutter' && !Object.hasOwn(r, 'fuel')), field);
      if (r.kind === 'smelt') {
        check(exact(r.fuel, ['item', 'count', 'batches']) && itemName(r.fuel.item) &&
          positive(r.fuel.count) && positive(r.fuel.batches), `${field}.fuel`);
      }
      catalog.set(r.output.item, r);
    }
    const stock = [];
    const protectedStock = new Map();
    let stackCount = 0;
    function addStacks(stacks, source, field, usable) {
      list(stacks, field);
      const slots = new Set();
      for (const [i, stack] of stacks.entries()) {
        check(object(stack) && itemName(stack.item) && positive(stack.count) &&
          Number.isSafeInteger(stack.slot) && stack.slot >= 0 && stack.slot <= LIMIT &&
          !slots.has(stack.slot), `${field}[${i}]`);
        slots.add(stack.slot);
        if (++stackCount > MAX_ENTRIES) fail({ code: 'bound_exceeded', bound: 'stacks', limit: MAX_ENTRIES });
        if (!usable) continue;
        // Presence of ANY extra field protects the stack, even empty/false metadata.
        if (!exact(stack, ['slot', 'item', 'count'])) {
          protectedStock.set(stack.item, (protectedStock.get(stack.item) ?? 0) + stack.count);
          continue;
        }
        stock.push({ item: stack.item, count: stack.count, source: { ...source, slot: stack.slot } });
      }
    }
    addStacks(inventory, { kind: 'inventory' }, 'inventory', true);
    const chestIds = new Set();
    for (const [i, chest] of chests.entries()) {
      check(exact(chest, ['id', 'authorized', 'inClaim', 'stacks']) && id(chest.id) &&
        !chestIds.has(chest.id), `chests[${i}]`);
      chestIds.add(chest.id);
      addStacks(chest.stacks, { kind: 'chest', chest: chest.id }, `chests[${i}].stacks`,
        chest.authorized === true && chest.inClaim === true);
    }
    const stationIds = new Set();
    for (const [i, station] of workstations.entries()) {
      check(exact(station, ['id', 'type', 'authorized', 'inClaim']) && id(station.id) &&
        ['crafting_table', 'furnace', 'stonecutter'].includes(station.type) && !stationIds.has(station.id),
      `workstations[${i}]`);
      stationIds.add(station.id);
    }
    const steps = [];
    function emit(step) {
      if (steps.length >= MAX_STEPS) fail({ code: 'bound_exceeded', bound: 'steps', limit: MAX_STEPS });
      const index = steps.length;
      steps.push(step);
      return { kind: 'step', step: index };
    }
    function reserve(item, count, path = [], purpose = 'ingredient') {
      const allocations = [];
      let remaining = count;
      // Reserve immediately, before recursion, so siblings cannot double-spend stock.
      for (const lot of stock) {
        if (lot.item !== item || lot.count === 0) continue;
        const taken = Math.min(remaining, lot.count);
        lot.count -= taken;
        let source = lot.source;
        if (source.kind === 'chest') {
          source = emit({ kind: 'take', chest: source.chest, slot: source.slot, item, count: taken });
        }
        allocations.push({ item, count: taken, source: { ...source } });
        remaining -= taken;
        if (remaining === 0) return allocations;
      }
      if (path.includes(item)) fail({ code: 'recipe_cycle', item, path: [...path, item] });
      if (path.length >= MAX_DEPTH) fail({ code: 'bound_exceeded', bound: 'depth', limit: MAX_DEPTH, item });
      const recipe = catalog.get(item);
      if (!recipe) fail({ code: purpose === 'fuel' ? 'missing_fuel' : 'missing_material',
        item, missing: remaining, required: count, protected: protectedStock.get(item) ?? 0,
        path: [...path, item] });
      let station = null;
      if (recipe.workstation !== null) {
        station = workstations.find(w => w.type === recipe.workstation && w.authorized === true && w.inClaim === true);
        if (!station) fail({ code: 'missing_workstation', type: recipe.workstation,
          recipe: recipe.id, item, requires: { authorized: true, inClaim: true } });
      }
      const batches = Math.ceil(remaining / recipe.output.count);
      const produced = bounded(batches * recipe.output.count, `${recipe.id}.output`);
      const nextPath = [...path, item];
      const inputs = recipe.ingredients.flatMap(ingredient => reserve(ingredient.item,
        bounded(ingredient.count * batches, `${recipe.id}.ingredients`), nextPath));
      const fuel = recipe.kind === 'smelt' ? reserve(recipe.fuel.item,
        bounded(Math.ceil(batches / recipe.fuel.batches) * recipe.fuel.count, `${recipe.id}.fuel`),
        nextPath, 'fuel') : [];
      const source = emit({ kind: recipe.kind, recipe: recipe.id, item, count: produced,
        batches, workstation: station?.id ?? null, inputs, fuel });
      if (produced > remaining) stock.push({ item, count: produced - remaining, source });
      allocations.push({ item, count: remaining, source: { ...source } });
      return allocations;
    }
    reserve(goal.item, goal.count, [], 'goal');
    return { goal, status: 'ready', steps, blocker: null };
  } catch (error) {
    if (!(error instanceof Blocked)) throw error;
    // No executable partial prefixes on failure; inputs were never mutated.
    return { goal, status: 'blocked', steps: [], blocker: error.blocker };
  }
}
