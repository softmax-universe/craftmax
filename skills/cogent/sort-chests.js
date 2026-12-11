// phrases: sort chests | organize chests | tidy storage
import { T, survey, action, category, failure } from './homestead.js';
export function policy(o, m) {
  const unsafe = () => ({ failed: `unsafe_observation: truncated storage view (${m.moved || 0} sorted, ${m.carry || 0} in transit)` });
  // A matched terminal receipt owns confirmed deltas even when this view is
  // truncated. Reconcile it once, then stop before dispatching another act.
  if (o.truncated && (!m.action?._tag || o.act?.tag !== m.action._tag)) return unsafe();
  const p = T.P(o), scanning = survey(o, m, p.radius ?? 16);
  if (scanning) return o.truncated ? unsafe() : scanning;
  if (!m.chests.length) return { failed: 'none_found: no visible nearby containers' };
  if (!m.plan) {
    const destinations = {};
    for (const c of m.chests) if (c.category && !destinations[c.category]) destinations[c.category] = c;
    m.plan = [];
    for (const source of m.chests) for (const [item, count] of Object.entries(source.items).sort()) {
      const destination = destinations[category(item)];
      if (destination && destination !== source) m.plan.push({ source: source.pos, destination: destination.pos, item, remaining: count });
    }
    m.index = 0; m.stage = 'source'; m.moved = 0; m.transfers = 0; m.carry = 0;
  }
  const job = m.plan[m.index];
  if (!job) return { done: true };
  // Bound work without calling an unfinished sort a success.
  if (m.stage === 'source' && m.transfers >= (p.maxMoves ?? 64)) return { failed: `budget_exhausted: ${m.moved} sorted; rerun to continue` };
  // Material-only store cannot distinguish our own named/enchanted stack from
  // withdrawn stock. Refuse before take rather than swap the helper's property.
  if (m.stage === 'take' && !m.action?._tag && (o.items[job.item] || 0) > 0) return { failed: 'ambiguous_inventory: matching material already carried' };
  if (m.stage === 'store' && !m.action?._tag && (o.items[job.item] || 0) !== m.carry) return { failed: `ambiguous_inventory: transit stock changed (${m.moved} sorted, ${m.carry} in transit)` };
  const spec = m.stage === 'source' ? { kind: 'goto', ...job.source, r: 2, timeout: 40 }
    : m.stage === 'take' ? { kind: 'take', ...job.source, item: job.item, count: Math.min(64, job.remaining), timeout: 40 }
    : m.stage === 'destination' ? { kind: 'goto', ...job.destination, r: 2, timeout: 40 }
    : { kind: 'store', ...job.destination, item: job.item, count: m.carry, timeout: 40 };
  const r = action(o, m, spec);
  if (r.pending) return r.output;
  // Runner binds item/count evidence to intent, even on partial failed receipts.
  const n = r.evidence.count || 0;
  if (spec.kind === 'take') { m.carry += n; job.remaining -= n; }
  if (spec.kind === 'store') { m.carry -= n; m.moved += n; }
  if (!r.ok) return failure(r, ` (${m.moved} sorted, ${m.carry} in transit)`);
  if (o.truncated) return unsafe();
  if (m.stage === 'source') m.stage = 'take';
  else if (m.stage === 'take') { m.transfers++; m.stage = 'destination'; }
  else if (m.stage === 'destination') m.stage = 'store';
  else if (!m.carry) { if (!job.remaining) m.index++; m.stage = 'source'; }
  return {};
}
