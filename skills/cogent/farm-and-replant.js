// phrases: farm and replant | harvest and replant | tend farm
import { T, blocks, key, air, distance, survey, action, failure } from './homestead.js';
const crops = {
  'minecraft:wheat': 'minecraft:wheat_seeds',
  'minecraft:carrots': 'minecraft:carrot',
  'minecraft:potatoes': 'minecraft:potato',
  'minecraft:beetroots': 'minecraft:beetroot_seeds',
};
export function policy(o, m) {
  if (o.truncated) return { failed: 'unsafe_observation: truncated farm view' };
  const p = T.P(o), crop = p.crop ?? 'minecraft:wheat', seed = crops[crop];
  m.origin ??= { ...o.own.pos }; m.base ??= { ...o.items };
  m.stage ??= 'harvest';
  if (m.stage === 'harvest') {
    // Maturity and exact targeting are adapter-owned. Harvest only once from
    // the starting stance: the wire has no target/radius fields. Paper replants
    // atomically per crop; other profiles must confirm the same in their receipt.
    const r = action(o, m, { kind: 'harvest', crop: crop.slice(10), count: p.count ?? 64, replant: true, timeout: 60 });
    if (r.pending) return r.output;
    if (!r.ok && r.code !== 'none_found') return failure(r);
    if (r.ok && r.evidence.changed !== r.evidence.replanted) return { failed: 'shortfall: harvest did not confirm every replant' };
    m.stock = { ...o.items };
    // Only fixed-yield staple produce has an unambiguous vanilla budget.
    // Variable seed/root drops and mismatched gains are retained, not credited.
    const produce = {'minecraft:wheat':'minecraft:wheat','minecraft:beetroots':'minecraft:beetroot'}[crop];
    const gain = produce ? (o.items[produce]||0)-(m.base[produce]||0) : 0;
    m.gains = r.ok && produce && gain === r.evidence.changed ? {[produce]:gain} : {};
    m.stage = 'sow'; m.sown = []; return {};
  }
  if (m.stage === 'sow') {
    const visible = blocks(o);
    const soil = visible.find(b => b.name === 'minecraft:farmland' && distance(b.pos, m.origin) <= (p.radius ?? 8)
      && distance({x:b.pos.x+.5,y:b.pos.y+.5,z:b.pos.z+.5},o.own.pos) <= 4
      && !m.sown.includes(key(b.pos)) && !(m.skipped || []).includes(key(b.pos)) && !visible.some(a => a.pos.x === b.pos.x && a.pos.z === b.pos.z && a.pos.y === b.pos.y + 1 && !air(a)));
    if (!m.soil && soil) m.soil = soil.pos;
    if (!m.soil) { m.stage = 'survey'; return {}; }
    if (!m.action?._tag && (!(o.items[seed] > 0) || !Object.entries(o.items).some(([item,n]) => /^minecraft:(wooden|stone|iron|golden|diamond|netherite)_hoe$/.test(item) && n > 0))) return { failed: 'missing_materials: empty farmland needs matching seed and carried hoe' };
    // Do not till arbitrary dirt or approach through planted farmland. Reach
    // refusals terminate normally; no guessed retry or destructive fallback.
    const r = action(o, m, { kind: 'till_sow', ...m.soil, seed, timeout: 40 });
    if (r.pending) return r.output;
    if (!r.ok) {
      if (r.code === 'out_of_reach' && o.act?.status === 'rejected' && Object.keys(r.evidence).length === 0) {
        (m.skipped ??= []).push(key(m.soil)); m.soil = null; return {};
      }
      return failure(r);
    }
    m.stock[seed] = (m.stock[seed] || 0)-1; m.gains[seed] = Math.max(0,(m.gains[seed] || 0)-1);
    m.sown.push(key(m.soil)); m.soil = null;
    if (m.sown.length >= (p.count ?? 64)) m.stage = 'survey';
    return {};
  }
  if (m.stage === 'survey') {
    const scanning = survey(o, m, p.radius ?? 8);
    if (scanning) return scanning;
    m.food = m.chests.find(c => c.category === 'food');
    const eligible = Object.entries(m.gains).filter(([item,n])=>n>0 && !(m.base[item]>0));
    if (eligible.some(([item])=>(o.items[item]||0)!==(m.stock[item]||0))) return { failed: 'ambiguous_inventory: harvest stock changed during survey' };
    m.deposit = eligible.filter(([item, n]) =>
      (item === crop || item === seed || item === ({ 'minecraft:carrots': 'minecraft:carrot', 'minecraft:potatoes': 'minecraft:potato', 'minecraft:beetroots': 'minecraft:beetroot' })[crop])
      // Material-only store cannot select around preexisting named stacks.
      && n > (item === seed ? 1 : 0))
      .map(([item, n]) => ({ item, current: m.stock[item], count: n - (item === seed ? 1 : 0) }));
    if (!m.food || !m.deposit.length) return { done: true };
    m.stage = 'approach'; return {};
  }
  const job = m.deposit[0];
  if (!job) return { done: true };
  if (m.stage === 'store' && !m.action?._tag && (o.items[job.item] || 0) !== job.current) return { failed: 'ambiguous_inventory: planned surplus changed' };
  const r = action(o, m, m.stage === 'approach' ? { kind: 'goto', ...m.food.pos, r: 2, timeout: 40 }
    : { kind: 'store', ...m.food.pos, item: job.item, count: Math.min(64, job.count), timeout: 40 });
  if (r.pending) return r.output;
  if (!r.ok) return failure(r);
  if (m.stage === 'approach') m.stage = 'store';
  else { job.count -= r.evidence.count; job.current -= r.evidence.count; if (!job.count) m.deposit.shift(); }
  return {};
}
