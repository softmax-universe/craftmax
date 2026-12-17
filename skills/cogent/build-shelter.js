// Adapted from coworld-minecraft build-shelter.js / _toolbox.js blueprint chain.
// See THIRD_PARTY_NOTICES.md. CraftMax has no build_sites query or crafting actuator.
// phrases: build a shelter | build a house | build a hut
import { T, placeable, shellCount } from './_toolbox.js';
const AIR = new Set(['minecraft:air', 'minecraft:cave_air']);
// Conservative observed ground, as in minds/core/build-survey.js. A named
// non-air block is not necessarily solid (water, plants, slabs, etc.).
const GROUND = new Set(['stone', 'dirt', 'grass_block', 'deepslate', 'bedrock', 'sandstone', 'red_sandstone', 'granite', 'diorite', 'andesite', 'tuff', 'calcite', 'end_stone', 'netherrack', 'basalt', 'blackstone', 'terracotta', 'clay'].map(n => `minecraft:${n}`));
const key = p => `${p.x},${p.y},${p.z}`;
function supportedSite(site, size, seen) {
  for (let x = 0; x < size.x; x++) for (let z = 0; z < size.z; z++) {
    const base = seen.get(key({ x: site.x + x, y: site.y - 1, z: site.z + z }));
    if (!GROUND.has(base) && !placeable(base)) return false;
    for (let y = 0; y < size.y; y++) {
      if (!AIR.has(seen.get(key({ x: site.x + x, y: site.y + y, z: site.z + z })))) return false;
    }
  }
  return true;
}
export function policy(obs, mem) {
  const P = T.P(obs), shape = P.blueprint ?? 'hut', width = P.size ?? 4;
  const size = shape === 'floor' ? { x: width, y: 1, z: width } : shape === 'wall' ? { x: width, y: 3, z: 1 } : shape === 'pillar' ? { x: 1, y: width, z: 1 } : { x: width, y: 4, z: width };
  if (size.x * size.y * size.z > 96 || (shape === 'hut' && width < 3)) return { failed: 'invalid_region: blueprint envelope must fit 96 cells; huts need width >=3' };
  if (P.light) return { failed: 'unsupported: no CraftMax torch actuator' };
  mem.block ??= P.block || Object.keys(obs.items).filter(placeable).sort((a, b) => obs.items[b] - obs.items[a] || a.localeCompare(b))[0] || 'minecraft:dirt';
  const need = shape === 'hut' ? shellCount(size) : size.x * size.y * size.z;
  if (mem.build?._tag) {
    const r = T.run(mem.build, obs, {});
    if (r.running) return r.c;
    return r.ok && r.evidence.completed === need && r.evidence.changed.length === need && !r.evidence.skipped.length ? { done: true } : { failed: `${r.ok ? 'shortfall' : r.code}: ${r.note || 'blueprint did not confirm every cell'}` };
  }
  // Check fresh observations before collection and again before blueprint
  // dispatch. Never re-preflight an in-flight build against its own placements.
  const seen = new Map();
  for (const b of obs.observedBlocks || T.blocks(obs)) {
    const k = key(b.pos);
    if (seen.has(k) && seen.get(k) !== b.name) return { failed: 'conflicting_observations: shelter survey disagrees on a cell' };
    seen.set(k, b.name);
  }
  if (!mem.site) {
    const p = obs.own.pos;
    const candidates = P.x !== undefined && P.y !== undefined && P.z !== undefined
      ? [{ x: P.x, y: P.y, z: P.z }]
      : [[1, 0], [-width, 0], [0, 1], [0, -width]].map(([dx, dz]) => ({ x: p.x + dx, y: p.y, z: p.z + dz }));
    mem.site = candidates.find(site => supportedSite(site, size, seen));
  }
  if (!mem.site || !supportedSite(mem.site, size, seen)) return { failed: 'no_visible_site: need a fully observed empty envelope and solid base support; unknown cells are not air or support' };
  const have = obs.items[mem.block] || 0;
  if (have < need || mem.gather?._tag) {
    mem.gather ??= {};
    if (!mem.gather._tag) mem.before = have;
    const r = T.run(mem.gather, obs, { kind: 'collect', block: mem.block, count: Math.min(64, Math.max(1, need - have)), timeout: 60 });
    if (r.running) return r.c;
    return !r.ok ? { failed: `${r.code}: ${r.note}` } : have <= mem.before ? { failed: 'shortfall: collection did not increase building material' } : {};
  }
  return T.run(mem.build ??= {}, obs, { kind: 'blueprint', shape, ...mem.site, size, block: mem.block, timeout: 60 }).c;
}
