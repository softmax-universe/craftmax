// Deterministic vanilla reference facts, never server inventory or permissions.
// Run after npm --prefix connector ci. No runtime network or JavaScript required.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire(new URL('../connector/package.json', import.meta.url));
const reg = require('minecraft-data')('1.21.8');
const vanilla = JSON.parse(readFileSync(new URL('../connector/data/recipes-1.21.8.json', import.meta.url)));
const ns = n => n.startsWith('minecraft:') ? n : `minecraft:${n}`;
const alts = s => Array.isArray(s) ? [...new Set(s.flatMap(alts))] : s.startsWith('#') ? vanilla.tags[s.slice(1)] : [s];
const items = Object.fromEntries(reg.itemsArray.map(i => [ns(i.name), { recipes: [], mines: [] }]));
for (const [id, r] of Object.entries(vanilla.recipes)) {
  const output = typeof r.result === 'string' ? r.result : r.result?.id;
  if (!items[output]) continue;
  const recipe = { id, count: r.result?.count || 1, station: null, slots: [] };
  if (r.type === 'minecraft:crafting_shaped') {
    // Each occupied slot independently accepts the tag, including mixed wood.
    for (const row of r.pattern) for (const c of row) if (c !== ' ') recipe.slots.push({ alts: alts(r.key[c]), count: 1 });
    if (r.pattern.length > 2 || r.pattern.some(row => row.length > 2)) recipe.station = 'minecraft:crafting_table';
  } else if (r.type === 'minecraft:crafting_shapeless') {
    recipe.slots = r.ingredients.map(s => ({ alts: alts(s), count: 1 }));
    if (r.ingredients.length > 4) recipe.station = 'minecraft:crafting_table';
  } else if (r.type === 'minecraft:smelting') {
    recipe.station = 'minecraft:furnace'; recipe.slots = [{ alts: alts(r.ingredient), count: 1 }]; recipe.smelt = true;
  } else continue; // special native serializers and smithing are not inferred
  if (recipe.slots.some(s => !Array.isArray(s.alts) || !s.alts.length)) throw Error(`unresolved tag: ${id}`);
  items[output].recipes.push(recipe);
}
// Natural harvest sources only. Do not suggest dismantling crafted structures.
const natural = /(?:_ore$|_log$|_stem$)|^(?:stone|deepslate|dirt|grass_block|coarse_dirt|sand|red_sand|gravel|andesite|diorite|granite|tuff|clay|netherrack|blackstone|end_stone|ancient_debris)$/;
const rank = n => ({wooden:0,stone:1,iron:2,diamond:3,netherite:4,golden:5}[n.split('_')[0]] ?? 9);
const drops = {};
for (const b of reg.blocksArray.filter(b => natural.test(b.name))) {
  const tools = Object.keys(b.harvestTools || {}).map(id => reg.items[id]?.name).filter(Boolean).sort((a,b) => rank(a)-rank(b) || a.localeCompare(b));
  const loot = reg.blockLoot[b.name]?.drops || (b.drops || []).map(id => ({item:reg.items[id]?.name,dropChance:1}));
  for (const d of loot) {
    // minecraft-data splits silk/non-silk variants with 0.5 weights; the
    // noSilkTouch branch is guaranteed with the ordinary tools we model.
    if (!d.item || d.silkTouch || (d.dropChance < 1 && !d.noSilkTouch) || !items[ns(d.item)]) continue;
    const count = d.stackSizeRange?.[0] || 1;
    items[ns(d.item)].mines.push({block:ns(b.name),tools:tools.map(ns),count});
    if (count === 1 && loot.filter(d => !d.silkTouch).length === 1) drops[ns(b.name)] = ns(d.item);
  }
}
const fuels = {'minecraft:coal':1600,'minecraft:charcoal':1600,'minecraft:coal_block':16000,'minecraft:stick':100};
for (const n of Object.keys(items)) if (!/^minecraft:(crimson|warped)_/.test(n) && /_(log|planks|wood)$/.test(n)) fuels[n] = 300;
const noSupport = /^(?:torch|wall_torch|soul_torch|redstone_torch|lantern|soul_lantern|ladder|rail|water|lever)$|_(?:button|carpet|sign|banner|pressure_plate|rail|torch|lantern)$/;
// Without block states, require every registered collision variant to be a
// single unit cube. Coarse boundingBox labels include chests and other partials.
const fullCube = b => {
  const ids = reg.blockCollisionShapes.blocks[b.name];
  return ids !== undefined && (Array.isArray(ids) ? ids : [ids]).every(id =>
    JSON.stringify(reg.blockCollisionShapes.shapes[id]) === '[[0,0,0,1,1,1]]');
};
const blocks = Object.fromEntries(reg.blocksArray.map(b => [ns(b.name), {
  support: b.boundingBox === 'block' && !noSupport.test(b.name),
  full: fullCube(b),
  gravity: /^(?:sand|red_sand|gravel|suspicious_sand|suspicious_gravel|anvil|chipped_anvil|damaged_anvil|dragon_egg)$|_concrete_powder$/.test(b.name),
}]));
const out = {blocks, version:'1.21.8' , registry:'minecraft-data@3.119.0', recipeSource:vanilla.source, items, fuels, drops};
writeFileSync(new URL('../coglets/minecraft-product/knowledge.json', import.meta.url), JSON.stringify(out));
console.log(`${Object.keys(items).length} items, ${Object.values(items).reduce((n,i)=>n+i.recipes.length,0)} recipes, ${Object.values(items).reduce((n,i)=>n+i.mines.length,0)} harvest sources`);
