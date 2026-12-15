// phrases: make torches | craft torches
// Carried stock only. Request one output; the canonical receipt and fresh
// inventory establish the server-defined batch yield, never recipe arithmetic.
import { danger } from './survival-toolbox.js';
const TORCH = 'minecraft:torch';
export function policy(o, m) {
  const p = o.task?.params ?? {}, total = p.total ?? 16, maxCrafts = p.maxCrafts ?? 16;
  if (!Number.isSafeInteger(total) || total < 1 || total > 64 || !Number.isSafeInteger(maxCrafts) || maxCrafts < 1 || maxCrafts > 16) return { failed: 'invalid_bounds: total 1..64 and maxCrafts 1..16 required' };
  const owner = o.owner;
  if (o.truncated || !owner?.online || !owner.player || !owner.stop_epoch || !owner.presence_epoch) return { failed: 'custody_changed: current owner/presence/Stop observation required' };
  const custody = JSON.stringify([owner.player, owner.stop_epoch, owner.presence_epoch]);
  m.custody ??= custody;
  if (m.custody !== custody) return { failed: 'custody_changed: owner/presence/Stop changed' };
  const have = o.items[TORCH] ?? 0;
  if (m.pending) {
    if (o.act?.tag !== m.pending.tag) {
      if (have !== m.pending.before || JSON.stringify([o.items['minecraft:stick'] ?? 0, o.items['minecraft:coal'] ?? 0, o.items['minecraft:charcoal'] ?? 0]) !== m.pending.ingredients) return { failed: 'stock_changed: inventory changed before dispatch' };
      const unsafe = danger(o); if (unsafe) return { failed: unsafe };
      return {};
    }
    const receipt = o.act;
    if (receipt.status !== 'done') return { failed: `${receipt.code}: torch craft refused; no retry` };
    // Never add receipt counts to stock or infer a recipe multiplier.
    if (have <= m.pending.before) return { failed: 'no_progress: fresh torch stock did not increase' };
    if (receipt.evidence?.item !== TORCH || !Number.isSafeInteger(receipt.evidence.count) || receipt.evidence.count < 1 || have - m.pending.before !== receipt.evidence.count) return { failed: 'verification_failed: fresh torch stock does not match craft receipt' };
    delete m.pending;
  }
  if (have >= total) return { done: true };
  const unsafe = danger(o); if (unsafe) return { failed: unsafe };
  if ((m.crafts ?? 0) >= maxCrafts) return { failed: 'craft_budget: torch stock target not reached' };
  if (!(o.items['minecraft:stick'] >= 1) || !((o.items['minecraft:coal'] ?? 0) + (o.items['minecraft:charcoal'] ?? 0) >= 1)) return { failed: 'missing_materials: carried stick and coal or charcoal required' };
  m.crafts = (m.crafts ?? 0) + 1;
  const tag = `${o.task.id}:${o.sequence}:torch-${m.crafts}`;
  m.pending = { tag, before: have, ingredients: JSON.stringify([o.items['minecraft:stick'] ?? 0, o.items['minecraft:coal'] ?? 0, o.items['minecraft:charcoal'] ?? 0]) };
  return { act: { kind: 'craft', item: TORCH, count: 1, timeout: 20, tag } };
}
