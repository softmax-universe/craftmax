// Standalone offline policy; intentionally not registered or an acquisition planner.
const MAX_AGE = 5000;
const bounded = (v, n = 128) => typeof v === 'string' && v.length > 0 && v.length <= n;
const resource = v => bounded(v) && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
const identity = v => typeof v === 'string' && v.length <= 4096;
const only = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => keys.includes(k));
const key = v => JSON.stringify([v.item, v.components]);
const refuse = code => ({ failed: code });

export function policy(o, m) {
  // A revoked invocation cannot be revived by a late receipt or an ABA reconnect.
  if (m.fenced) return refuse(m.fenced);
  const owner = o.owner;
  if (o.connected !== true || owner?.online !== true || owner.player !== o.expectedOwner
      || !bounded(o.app) || !bounded(o.body) || !bounded(o.world)
      || !bounded(owner?.player) || !bounded(owner.stop_epoch, 36) || !bounded(owner.presence_epoch, 36)) {
    m.fenced = 'custody_changed';
    return refuse(m.fenced);
  }
  const scope = JSON.stringify([o.app, o.body, o.world, owner.player, owner.stop_epoch, owner.presence_epoch, o.task?.id]);
  if (m.scope !== undefined && m.scope !== scope) {
    m.fenced = 'custody_changed';
    return refuse(m.fenced);
  }
  m.scope = scope;
  // This subset dispatches nothing. Any outstanding/late receipt requires host
  // reconciliation, not receipt arithmetic or automatic continuation.
  if (o.act != null || o.bodyTask != null || o.outcomeUnknown === true) {
    m.fenced = 'outcome_unknown: reconcile outstanding action before a new invocation';
    return { ...refuse(m.fenced), unknown: true };
  }
  const p = o.task?.params;
  const targets = JSON.stringify(p?.targets);
  if (m.targets !== undefined && m.targets !== targets) {
    m.fenced = 'targets_changed: start a new owner invocation';
    return refuse(m.fenced);
  }
  if (!bounded(o.task?.id, 80) || !only(p, ['targets']) || !Array.isArray(p.targets)
      || p.targets.length < 1 || p.targets.length > 16
      || Array.from(p.targets).some(t => !only(t, ['item', 'components', 'count']) || !resource(t.item)
        || !identity(t.components) || !Number.isSafeInteger(t.count) || t.count < 0 || t.count > 64)
      || new Set(p.targets.map(key)).size !== p.targets.length) return refuse('invalid_targets: 1..16 distinct identities with counts 0..64 required');
  m.targets = targets;
  const stock = o.carried;
  // Observation ordering survives unknown/partial stock; it is not an inventory
  // success watermark. Never let an older complete view replace a newer gap.
  const ordered = Number.isSafeInteger(o.now) && Number.isSafeInteger(o.observedAt)
    && o.now >= o.observedAt && Number.isSafeInteger(o.sequence) && o.sequence >= 1
    && (m.seenSequence === undefined || (o.sequence >= m.seenSequence && o.observedAt >= m.seenAt));
  if (ordered) { m.seenSequence = o.sequence; m.seenAt = o.observedAt; }
  // No fallback to o.items: its material-only projection discards components.
  if (!ordered || !Number.isSafeInteger(o.now) || !Number.isSafeInteger(o.observedAt)
      || o.now < o.observedAt || o.now - o.observedAt > MAX_AGE
      || !Number.isSafeInteger(o.sequence) || o.sequence < 1 || o.truncated !== false
      || !stock || stock.complete !== true || stock.observedAt !== o.observedAt
      || stock.sequence !== o.sequence || stock.scope !== scope
      || !Array.isArray(stock.stacks) || stock.stacks.length > 256
      || Array.from(stock.stacks).some(s => !only(s, ['item', 'components', 'count']) || !resource(s.item)
        || !identity(s.components) || !Number.isSafeInteger(s.count) || s.count < 1 || s.count > 64)
      || (m.sequence !== undefined && (o.sequence < m.sequence || o.observedAt < m.at))) {
    return { ...refuse('unknown_stock: fresh complete component-identified carried inventory required'), unknown: true };
  }
  // Reusing a sequence with changed contents is not a fresh authoritative read.
  const fingerprint = JSON.stringify(stock);
  if (m.sequence === o.sequence && m.stock !== fingerprint) return { ...refuse('unknown_stock: contradictory observation'), unknown: true };
  m.sequence = o.sequence; m.at = o.observedAt; m.stock = fingerprint;
  const counts = new Map();
  for (const s of stock.stacks) counts.set(key(s), (counts.get(key(s)) ?? 0) + s.count);
  const deficits = p.targets.map(t => {
    const have = counts.get(key(t)) ?? 0;
    return { ...t, have, missing: Math.max(0, t.count - have) };
  });
  return deficits.some(t => t.missing > 0)
    ? { failed: 'missing_items: acquisition requires a separately authorized supported strategy', need: 'acquisition_required', deficits }
    : { done: true, deficits };
}
