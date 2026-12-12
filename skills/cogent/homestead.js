// Shared bounded homestead observations; no hidden scans or synthetic item gains.
import { T } from './_toolbox.js';
export { T };
export const key = p => `${p.x},${p.y},${p.z}`;
export const same = (a, b) => key(a) === key(b);
export const air = b => b?.name === 'minecraft:air';
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export function blocks(o) {
  const unique = new Map();
  for (const b of T.blocks(o)) {
    const old = unique.get(key(b.pos));
    if (old && old.name !== b.name) throw new Error('target_changed: conflicting block observations');
    unique.set(key(b.pos), b);
  }
  return [...unique.values()];
}
export function category(item) {
  if (!item.startsWith('minecraft:')) return 'misc';
  const n = item.slice(10);
  if (/(?:_pickaxe|_axe|_shovel|_hoe|_sword)$/.test(n) || /^(bow|crossbow|shears|fishing_rod|shield|flint_and_steel)$/.test(n)) return 'tools';
  if (/(?:_log|_wood|_stem|_hyphae|_planks|_sapling)$/.test(n) || /^(stick|bamboo|mangrove_propagule)$/.test(n)) return 'wood';
  if (/^(wheat|wheat_seeds|carrot|potato|poisonous_potato|beetroot|beetroot_seeds|bread|apple|golden_apple|melon_slice|melon_seeds|pumpkin|pumpkin_seeds|sugar_cane|sweet_berries|glow_berries|egg|beef|porkchop|chicken|mutton|rabbit|cod|salmon|baked_potato|cooked_[a-z_]+)$/.test(n)) return 'food';
  if (/redstone|repeater|comparator|piston|observer|dispenser|dropper|hopper|lever|daylight_detector/.test(n)) return 'misc';
  if (/(?:_ore|_ingot|_nugget)$/.test(n) || /^(stone|cobblestone|deepslate|cobbled_deepslate|granite|diorite|andesite|tuff|calcite|coal|charcoal|diamond|emerald|lapis_lazuli|raw_iron|raw_gold|raw_copper)$/.test(n)) return 'stone';
  return 'misc';
}
export function contents(items) {
  const out = {};
  const slots = new Set();
  for (const s of items) {
    if (slots.has(s.slot)) throw new Error('invalid_receipt: duplicate container slot');
    slots.add(s.slot); out[s.item] = (out[s.item] || 0) + s.count;
  }
  return out;
}
export function dominant(items) {
  const scores = {};
  for (const [item, n] of Object.entries(items)) scores[category(item)] = (scores[category(item)] || 0) + n;
  return Object.keys(scores).sort((a,b) => scores[b] - scores[a] || a.localeCompare(b))[0] || null;
}
export function containers(o, origin, radius, limit = 8) {
  const candidates = blocks(o).filter(b => /^minecraft:(chest|trapped_chest|barrel)$/.test(b.name))
    .sort((a,b) => distance(a.pos, origin) - distance(b.pos, origin) || key(a.pos).localeCompare(key(b.pos)));
  // Adjacent same-kind chest halves may alias one inventory. Keep one endpoint
  // per connected pair/group, never schedule transfers between its halves.
  const seen = new Set(), out = [];
  for (const b of candidates) {
    if (seen.has(key(b.pos))) continue;
    const group = [b]; seen.add(key(b.pos));
    for (let i = 0; i < group.length; i++) for (const c of candidates) {
      if (c.name !== 'minecraft:barrel' && c.name === group[i].name && c.pos.y === group[i].pos.y && distance(c.pos, group[i].pos) === 1 && !seen.has(key(c.pos))) { group.push(c); seen.add(key(c.pos)); }
    }
    // Group across the complete visible set before applying radius: an
    // out-of-radius alias must not split one inventory into transfer partners.
    const endpoint = group.find(c => distance(c.pos, origin) <= radius);
    if (endpoint) out.push({ pos: endpoint.pos, items: {} });
  }
  return out.slice(0, limit);
}
export function action(o, m, spec) {
  const r = T.run(m.action ??= {}, o, spec);
  return r.running ? { pending: true, output: r.c } : r;
}
export const failure = (r, suffix = '') => ({ failed: `${r.code}: ${r.note || ''}${suffix}` });
// Each container is approached and explicitly opened before its contents inform
// a plan. A refusal ends the task, never authorizes an unseen fallback chest.
export function survey(o, m, radius) {
  m.origin ??= { ...o.own.pos };
  m.chests ??= containers(o, m.origin, radius);
  m.scan ??= 0;
  if (m.scan >= m.chests.length) return null;
  const c = m.chests[m.scan];
  const r = action(o, m, m.open ? { kind: 'view_container', ...c.pos, timeout: 20 } : { kind: 'goto', ...c.pos, r: 2, timeout: 40 });
  if (r.pending) return r.output;
  if (!r.ok) return failure(r);
  if (!m.open) m.open = true;
  else { c.items = contents(r.evidence.items); c.category = dominant(c.items); m.open = false; m.scan++; }
  return {};
}
