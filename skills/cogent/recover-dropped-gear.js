// Standalone opt-in leaf. Canonical state alone cannot authorize recovery.
import { T } from './_toolbox.js';
import { validateContract, validateReceipt } from './schema.mjs';

const text = v => typeof v === 'string' && v.length > 0 && v.length <= 200;
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b)
    && a.length === b.length && a.every((v, i) => same(v, b[i]));
  return object(a) && object(b) && Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
};
const pos = p => p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k]));
const within = (claim, p) => pos(claim?.min) && pos(claim?.max) && pos(p)
  && ['x', 'y', 'z'].every(k => claim.min[k] <= p[k] && p[k] <= claim.max[k]);
const distance = (a, b) => Math.hypot(...['x', 'y', 'z'].map(k => a[k] - b[k]));
const fresh = (at, now) => integer(at, 0, now) && now - at <= 1000;
const scopeKeys = ['owner', 'ownerEpoch', 'world', 'worldEpoch', 'body', 'app', 'custodyEpoch', 'stopEpoch', 'presenceEpoch', 'claimEpoch'];
const scope = s => Object.fromEntries(scopeKeys.map(k => [k, s[k]]));
function inventory(v) {
  if (!Array.isArray(v) || v.length > 64) return false;
  const slots = new Set();
  return v.every(s => object(s) && integer(s.slot, 0, 63) && !slots.has(s.slot) && slots.add(s.slot)
    && text(s.item) && text(s.components) && integer(s.count, 1, 64));
}
function normalized(v) { return [...v].sort((a, b) => a.slot - b.slot); }

// observe is a synchronous, read-only, authoritative host seam, never task data.
// Its atomicAdmission contract must also be enforced by the embedding host at
// final dispatch. The stock runner has no such seam and cannot use this leaf.
export function createPolicy({ observe } = {}) {
  return function recovery(o, m) {
    if (m.terminal) return structuredClone(m.terminal);
    const fail = reason => {
      m.terminal = { failed: reason, ...(m.pending ? { unknown: true } : {}) };
      return structuredClone(m.terminal);
    };
    if (typeof observe !== 'function') return fail('unavailable: trusted recovery host required');
    let s;
    try { s = structuredClone(observe(o)); } catch { return fail('unavailable: recovery observation failed'); }
    if (!s || !integer(s.now, 0, Number.MAX_SAFE_INTEGER) || !fresh(s.at, s.now)
      || s.task !== o.task?.id || s.sequence !== o.sequence) return fail('stale_observation: host snapshot not bound to this tick');
    if (!scopeKeys.every(k => text(s[k])) || s.online !== true || s.stopped !== false
      || s.owner !== o.owner?.player || s.body !== o.body || s.app !== o.app) return fail('custody_lost: owner/body/app unavailable');
    if (m.scope && !same(m.scope, scope(s))) return fail('custody_lost: scope epoch changed');
    if (!m.scope) {
      const p = o.task?.params || {};
      if (Object.keys(p).some(k => !['drop', 'count', 'timeout'].includes(k)) || !text(p.drop)
        || !integer(p.count, 1, 64) || !integer(p.timeout ?? 10, 1, 30)) return fail('invalid_goal: exact drop/count and timeout required');
      m.goal = { drop: p.drop, count: p.count, timeout: p.timeout ?? 10 };
      m.scope = scope(s); m.task = o.task.id; m.started = s.now; m.lastNow = s.now;
    }
    const p = o.task.params || {};
    if (o.task.id !== m.task || Object.keys(p).some(k => !['drop', 'count', 'timeout'].includes(k))
      || p.drop !== m.goal.drop || p.count !== m.goal.count || (p.timeout ?? 10) !== m.goal.timeout) return fail('goal_changed: recovery goal is frozen');
    if (s.now < m.lastNow || s.now - m.started >= m.goal.timeout * 1000) return fail('budget_exhausted: recovery expired');
    m.lastNow = s.now;
    if (s.pickupSupported !== true || s.atomicAdmission !== true) return fail('unavailable: untargeted pickup needs atomic host admission');
    if (!pos(s.position) || !within(s.claim, s.position) || s.protected !== false) return fail('not_in_claim: recovery is protected or unobserved');
    if (!inventory(s.inventory)) return fail('unavailable: exact inventory required');
    if (m.pending) {
      if (o.act?.tag !== m.action._tag) {
        // A mismatched/duplicate result is never permission for a new pickup.
        if (o.act) return fail('unknown_receipt: unmatched pickup result');
        return {};
      }
      try {
        const { tag, ...receipt } = o.act;
        validateReceipt(receipt, 'mc.pickup', { body: s.body, deadline_s: m.goal.timeout, args: {} });
      }
      catch { return fail('unknown_receipt: invalid canonical pickup receipt'); }
      const r = s.receipt;
      if (o.act.status !== 'done' || o.act.code !== 'picked_up' || !r || r.tag !== o.act.tag
        || !fresh(r.at, s.now) || !same(r.scope, m.scope) || r.drop !== m.goal.drop || r.revision !== m.drop.revision
        || r.item !== m.drop.item || r.components !== m.drop.components || r.count !== m.goal.count
        || r.slot !== m.slot || !inventory(r.before) || !same(normalized(r.before), m.before) || !inventory(r.after)
        || !same(normalized(r.after), normalized(s.inventory))
        || o.act.evidence.item !== r.item || o.act.evidence.count !== r.count) return fail('unknown_receipt: exact attributed pickup not confirmed');
      // The host reports the exact destination slot; all other slots must be
      // unchanged, including item components (names/enchants/damage).
      const after = normalized(r.after), old = m.before.find(v => v.slot === r.slot);
      const next = after.find(v => v.slot === r.slot);
      if (!next || next.item !== r.item || next.components !== r.components
        || (old && (old.item !== r.item || old.components !== r.components))
        || next.count !== (old?.count || 0) + r.count
        || !same(m.before.filter(v => v.slot !== r.slot), after.filter(v => v.slot !== r.slot))) return fail('unknown_receipt: inventory conservation failed');
      T.run(m.action, o, m.spec); // consume exactly one matched terminal tag
      m.pending = false;
      m.terminal = { done: true, recovered: r.count, drop: r.drop };
      return structuredClone(m.terminal);
    }
    // mc.pickup cannot select an entity. Require the COMPLETE atomic candidate
    // set to contain only the requested drop; visible entities are insufficient.
    if (s.completeCandidates !== true || !Array.isArray(s.drops) || s.drops.length !== 1) return fail('unavailable: pickup candidate set is ambiguous');
    const d = s.drops[0];
    if (!object(d) || d.id !== m.goal.drop || d.owner !== s.owner || d.ownerEpoch !== s.ownerEpoch
      || d.world !== s.world || d.worldEpoch !== s.worldEpoch || !text(d.revision)
      || !text(d.components) || !fresh(d.at, s.now)) return fail('foreign_drop: trusted attribution missing or stale');
    try { validateContract(d.item, 'defs.json', 'resource_id'); } catch { return fail('unavailable: invalid item'); }
    if (!pos(d.pos) || !within(s.claim, d.pos) || d.protected !== false || d.reachable !== true
      || distance(s.position, d.pos) > 8) return fail('not_reachable: fresh claim/protection/reach required');
    if (d.count !== m.goal.count || !integer(d.count, 1, 64)) return fail('invalid_goal: exact whole-drop count required');
    const slot = s.capacitySlot, old = s.inventory.find(v => v.slot === slot);
    if (!integer(slot, 0, 63) || (old && (old.item !== d.item || old.components !== d.components))
      || !integer(s.stackLimit, 1, 64) || (old?.count || 0) + d.count > s.stackLimit) return fail('capacity: exact fitting slot required');
    m.before = normalized(s.inventory); m.drop = d; m.slot = slot;
    m.spec = { kind: 'pickup', timeout: m.goal.timeout };
    m.action = {}; m.pending = true;
    return T.run(m.action, o, m.spec).c;
  };
}
export const policy = createPolicy();
