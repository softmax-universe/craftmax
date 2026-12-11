// phrases: fell and replant | chop and replant | replant a tree
import { T, blocks, key, same, air, distance, action, failure } from './homestead.js';
const species = /^minecraft:(oak|birch|spruce|jungle|acacia|dark_oak|cherry)_log$/;
export function policy(o, m) {
  if (o.truncated) return { failed: 'unsafe_observation: truncated tree view' };
  const p = T.P(o), visible = blocks(o);
  m.origin ??= { ...o.own.pos };
  if (!m.logs) {
    const bases = visible.filter(b => species.test(b.name) && distance(b.pos, m.origin) <= (p.radius ?? 16)
      && visible.some(s => s.pos.x === b.pos.x && s.pos.z === b.pos.z && s.pos.y === b.pos.y - 1 && /^minecraft:(dirt|grass_block)$/.test(s.name)))
      .sort((a,b) => distance(a.pos,m.origin)-distance(b.pos,m.origin));
    for (const base of bases) {
      const name = species.exec(base.name)[1], logs = [base], seen = new Set([key(base.pos)]);
      for (let i = 0; i < logs.length; i++) for (const b of visible) {
        if (b.name === base.name && !seen.has(key(b.pos)) && distance(b.pos,logs[i].pos) === 1) { logs.push(b); seen.add(key(b.pos)); }
      }
      // A leaf witness distinguishes a tree candidate from an isolated stored
      // log. No discovery of hidden blocks and no partial budget felling.
      if (logs.length > (p.maxLogs ?? 64) || logs.some(b => distance(b.pos,m.origin) > (p.radius ?? 16))) continue;
      if (!visible.some(b => b.name === `minecraft:${name}_leaves` && logs.some(l => distance(b.pos,l.pos) <= 2))) continue;
      m.logs = logs.sort((a,b) => b.pos.y-a.pos.y || key(a.pos).localeCompare(key(b.pos)));
      m.stump = base.pos; m.sapling = `minecraft:${name}_sapling`; m.stage = 'approach'; m.index = 0; break;
    }
    if (!m.logs) return { failed: 'none_found: no bounded visible tree on dirt/grass' };
  }
  const log = m.logs[m.index];
  if (!log) {
    if (!m.action?._tag && !(o.items[m.sapling] > 0)) return { done: true };
    const stump = visible.find(b => same(b.pos,m.stump));
    const soil = visible.find(b => b.pos.x === m.stump.x && b.pos.z === m.stump.z && b.pos.y === m.stump.y-1);
    if (!m.action?._tag && (!air(stump) || !/^minecraft:(dirt|grass_block)$/.test(soil?.name ?? ''))) return { failed: 'target_changed: stump or soil changed' };
    const r = action(o,m,{ kind: 'place', ...m.stump, block: m.sapling, face: 'top', timeout: 40 });
    if (r.pending) return r.output;
    return r.ok ? { done: true } : failure(r);
  }
  const spec = m.stage === 'approach' ? { kind: 'goto', x: log.pos.x, y: m.stump.y, z: log.pos.z, r: 1, timeout: 40 }
    : { kind: 'dig', ...log.pos, expectedBlock: log.name, timeout: 40 };
  const r = action(o,m,spec);
  if (r.pending) return r.output;
  if (!r.ok) return failure(r);
  if (m.stage === 'approach') {
    if (!visible.some(b => same(b.pos,log.pos) && b.name === log.name)) return { failed: 'target_changed: tree changed during approach' };
    m.stage = 'dig';
  } else { m.index++; m.stage = 'approach'; }
  return {};
}
