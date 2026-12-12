// Refresh exact state properties, IDs and recipes from mcmeta 26.4-summary exports.
// node generate.mjs <blocks/data.json> <registries/data.json> <data/recipe/data.json>
// Curated block selection, physical metadata, mechanics and palettes are maintained separately.
import { readFileSync, writeFileSync } from 'node:fs';
const load = path => JSON.parse(readFileSync(path, 'utf8'));
const local = file => new URL(file, import.meta.url);
const [states, registry, vanilla] = process.argv.slice(2).map(load);
const blocks = load(local('blocks.json'));
const recipes = load(local('recipes.json'));
for (const b of blocks) {
  const name = b.block.replace(/^minecraft:/, '');
  if (!states[name]) throw Error('unknown 26.4 block: ' + name);
  b.states = Object.entries(states[name][0]).map(([name, values]) => ({ name, values }));
}
for (const r of recipes) {
  const recipe = vanilla[r.source_recipe.replace(/^minecraft:/, '')];
  if (!recipe || recipe.result.id !== r.result) throw Error('unknown 26.4 recipe: ' + r.id);
  r.type = recipe.type.replace(/^minecraft:/, '');
  r.count = recipe.result.count ?? 1;
  for (const key of ['pattern', 'key', 'ingredients', 'cook_ticks']) delete r[key];
  for (const key of ['pattern', 'key', 'ingredients']) if (key in recipe) r[key] = recipe[key];
  if (recipe.ingredient) r.ingredients = [recipe.ingredient];
  if (recipe.cookingtime) r.cook_ticks = recipe.cookingtime;
  if ('experience' in recipe) r.experience = recipe.experience;
}
for (const [file, data] of [['blocks.json', blocks], ['recipes.json', recipes],
  ['valid-ids.json', [...new Set([...registry.block, ...registry.item])].sort()]]) {
  writeFileSync(local(file), JSON.stringify(data) + '\n');
}
console.log(`${blocks.length} blocks, ${recipes.length} recipes refreshed`);
