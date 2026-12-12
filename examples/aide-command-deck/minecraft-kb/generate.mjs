// Regenerates blocks.json and valid-ids.json from PrismarineJS/minecraft-data (pc/1.21.4) blocks.json + items.json.
// Usage: node generate.mjs <blocks.json> <items.json>. Offline at runtime; this script is only for maintainers.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const [blocksPath, itemsPath] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(blocksPath, 'utf8')), items = JSON.parse(readFileSync(itemsPath, 'utf8'));
const byName = new Map(raw.map(b => [b.name, b]));
const colors = ['white','orange','magenta','light_blue','yellow','lime','pink','gray','light_gray','cyan','purple','blue','brown','green','red','black'];
const woods = ['oak','spruce','birch','dark_oak'];
const stoneSet = base => [base + '_stairs', base + '_slab', base + '_wall'];
const families = {
  stone_bricks: [...stoneSet('stone_brick'), ...stoneSet('mossy_stone_brick'), 'stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks'],
  cobblestone: ['cobblestone', 'mossy_cobblestone', ...stoneSet('cobblestone'), ...stoneSet('mossy_cobblestone')],
  deepslate: ['deepslate', 'chiseled_deepslate', 'cracked_deepslate_bricks', 'cracked_deepslate_tiles', 'cobbled_deepslate', 'polished_deepslate',
    'deepslate_bricks', 'deepslate_tiles', ...['cobbled_deepslate', 'polished_deepslate', 'deepslate_brick', 'deepslate_tile'].flatMap(stoneSet)],
  terracotta: ['terracotta', ...colors.map(c => c + '_terracotta'), ...colors.map(c => c + '_glazed_terracotta')],
  concrete: [...colors.map(c => c + '_concrete'), ...colors.map(c => c + '_concrete_powder')],
  glass: ['glass', 'tinted_glass', 'glass_pane', ...colors.map(c => c + '_stained_glass'), ...colors.map(c => c + '_stained_glass_pane')],
  lighting: ['torch', 'wall_torch', 'soul_torch', 'lantern', 'soul_lantern', 'campfire', 'soul_campfire', 'sea_lantern', 'glowstone', 'end_rod', 'candle', 'jack_o_lantern', 'shroomlight'],
  utility: ['chain', 'bell', 'ladder', 'flower_pot', 'bookshelf', 'chest', 'barrel', 'crafting_table', 'furnace', 'smoker', 'blast_furnace', 'white_bed', 'red_bed', 'lectern', 'hay_block', 'bricks', 'brick_stairs', 'brick_slab', 'iron_bars', 'scaffolding', 'cauldron', 'composter', 'loom', 'anvil'],
  terrain: ['stone', 'dirt', 'grass_block', 'dirt_path', 'coarse_dirt', 'podzol', 'farmland', 'sand', 'red_sand', 'gravel', 'sandstone', 'water', 'lava', 'obsidian', 'moss_block', 'moss_carpet', 'short_grass', 'tall_grass', 'fern', 'dandelion', 'poppy', 'azure_bluet', 'rose_bush', 'peony', 'lilac', 'sunflower', 'vine', 'lily_pad', 'cobweb', 'snow_block', 'smooth_stone', 'smooth_stone_slab', 'polished_andesite', 'andesite', 'granite', 'diorite', 'white_wool', 'red_wool', 'blue_wool', 'white_carpet', 'red_carpet', 'cornflower', 'allium', 'oxeye_daisy', 'azalea', 'flowering_azalea', 'oak_sapling', 'spruce_sapling', 'birch_sapling', 'sweet_berry_bush', 'sandstone_stairs', 'sandstone_slab', 'cut_sandstone', 'stone_stairs', 'stone_slab', 'calcite', 'clay', 'snow', 'ice', 'packed_ice', 'prismarine', 'prismarine_bricks', 'dark_prismarine'],
};
for (const w of woods) families[w] = [w + '_planks', w + '_log', 'stripped_' + w + '_log', w + '_wood', 'stripped_' + w + '_wood',
  w + '_stairs', w + '_slab', w + '_fence', w + '_fence_gate', w + '_door', w + '_trapdoor', w + '_button', w + '_pressure_plate',
  w + '_sign', w + '_wall_sign', w + '_leaves'];
const kinds = [['_glazed_terracotta','glazed_terracotta'],['_concrete_powder','concrete_powder'],['_stained_glass_pane','pane'],['_glass_pane','pane'],['_stairs','stairs'],['_slab','slab'],['_wall_sign','wall_sign'],['_sign','sign'],
  ['_fence_gate','fence_gate'],['_fence','fence'],['_door','door'],['_trapdoor','trapdoor'],['_button','button'],['_pressure_plate','pressure_plate'],['_wall','wall'],['_leaves','leaves'],
  ['_stained_glass','glass'],['_concrete','concrete'],['_terracotta','terracotta'],['_planks','planks'],['_log','log'],['_wood','wood'],['_bed','bed'],['_carpet','carpet'],['_lantern','lantern'],['_campfire','campfire']];
const kindOf = n => kinds.find(([s]) => n.endsWith(s))?.[1] ?? (n === 'glass_pane' ? 'pane' : n === 'glass' ? 'glass' : 'full');
const title = n => n.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const stateRows = b => (b.states ?? []).map(s => ({ name: s.name, values: s.type === 'bool' ? ['true', 'false'] : s.values ?? [] }));
const out = [], seen = new Set();
for (const [family, names] of Object.entries(families)) for (const n of names) {
  const b = byName.get(n); if (!b) throw Error('unknown block ' + n);
  if (seen.has(n)) continue; seen.add(n);
  out.push({ id: 'block:' + n, block: 'minecraft:' + n, title: title(n), family, kind: kindOf(n), light: b.emitLight, transparent: b.transparent,
    solid: b.boundingBox === 'block', states: stateRows(b) });
}
writeFileSync(join(here, 'blocks.json'), JSON.stringify(out) + '\n');
const ids = [...new Set([...raw.map(b => b.name), ...items.map(i => i.name)])].sort();
writeFileSync(join(here, 'valid-ids.json'), JSON.stringify(ids) + '\n');
console.log(out.length + ' blocks, ' + ids.length + ' ids');
