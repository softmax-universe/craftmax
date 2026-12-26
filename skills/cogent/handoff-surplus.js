// Standalone, opt-in Minecraft policy. Not registered or wired into production.
// Host-only observation prerequisites and dispatch fencing: handoff-surplus.README.md.
import { contract, validate, validateContract, validateReceipt } from './schema.mjs';
import { registration, capability } from './adapter.mjs';

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const same = (a, b) => equal(canonical(a), canonical(b));
const boundedId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const fresh = (at, now) => Number.isSafeInteger(at) && at <= now && now - at <= 1000;
const inside = (box, p) => box && ['x', 'y', 'z'].every(k => p[k] >= box.min[k] && p[k] <= box.max[k]);
function totals(stacks) {
  if (!Array.isArray(stacks) || stacks.length > 128) throw Error('inventory_unavailable');
  const totals = Object.create(null);
  for (const stack of stacks) {
    // Reject lossy canonical held rows: they do not establish component identity.
    if (!stack || !same(Object.keys(stack).sort(), ['components', 'count', 'item'])
      || !stack.components || Array.isArray(stack.components) || typeof stack.components !== 'object') throw Error('inventory_identity_unavailable');
    validate(stack.item, contract('defs.json').$defs.resource_id);
    if (!Number.isSafeInteger(stack.count) || stack.count < 1 || stack.count > 64
      || JSON.stringify(stack.components).length > 4096) throw Error('inventory_unavailable');
    const key = JSON.stringify([stack.item, canonical(stack.components)]);
    totals[key] = (totals[key] ?? 0) + stack.count;
  }
  return totals;
}
function request(params) {
  if (!params || !same(Object.keys(params).sort(), ['count', 'item', 'reserve'])) throw Error('explicit_request_required');
  validate(params.item, contract('defs.json').$defs.resource_id);
  if (!Number.isSafeInteger(params.reserve) || params.reserve < 0 || params.reserve > 8192
    || !Number.isSafeInteger(params.count) || params.count < 1 || params.count > 64) throw Error('invalid_bounds');
  return params;
}
function context(obs) {
  const c = obs.handoff;
  // These revisions are supplied by an authenticated host, never task/model text.
  if (!c || !['session', 'custodyRevision', 'claimRevision', 'bodyRevision'].every(k => boundedId(c[k]))
    || typeof obs.world !== 'string' || !obs.world || obs.world !== c.ownerWorld) throw Error('unavailable: trusted_world_custody_required');
  for (const k of ['app', 'body', 'expectedOwner']) if (!boundedId(obs[k])) throw Error('unavailable: identity_required');
  const owner = obs.owner;
  if (!owner || owner.player !== obs.expectedOwner || owner.online !== true
    || !boundedId(owner.stop_epoch) || !boundedId(owner.presence_epoch)) throw Error('unavailable: owner_custody');
  if (!Number.isSafeInteger(obs.now) || !fresh(obs.observedAt, obs.now)
    || !fresh(c.inventoryAt, obs.now) || c.inventoryAt !== obs.observedAt || obs.truncated !== false) throw Error('unavailable: stale_inventory');
  validate(obs.own?.pos, contract('defs.json').$defs.pos);
  validate(owner.pos, contract('defs.json').$defs.pos);
  validateContract(obs.claim, 'defs.json', 'block_box');
  if (!inside(obs.claim, obs.own.pos) || !inside(obs.claim, owner.pos)) throw Error('unavailable: claim');
  // Cell coordinates are not a precise four-block reach witness. Native host
  // reach/LOS admission must also hold through the actual mutation callback.
  if (c.reachable !== true || c.reachAt !== obs.observedAt
    || Math.hypot(...['x', 'y', 'z'].map(k => owner.pos[k] - obs.own.pos[k])) > 3) throw Error('unavailable: fresh_reach_required');
  if (obs.bodyTask !== null) throw Error('unavailable: body_busy');
  const config = { app: obs.app };
  // Use the existing registration/schema gate, not a task-supplied supported flag.
  capability(registration(obs.registry, config), 'act', c.giveName,
    { body: obs.body, deadline_s: 10, args: { item: obs.task.params.item, count: obs.task.params.count } });
  return { app: obs.app, body: obs.body, owner: owner.player, world: obs.world, task: obs.task.id, giveName: c.giveName,
    stop: owner.stop_epoch, presence: owner.presence_epoch, session: c.session,
    custody: c.custodyRevision, claim: c.claimRevision, incarnation: c.bodyRevision };
}
function terminal(mem, result) { mem.terminal = result; return structuredClone(result); }

// obs.act, when present, is the host-correlated {tag, ...canonicalReceipt}.
// Persist mem.pending before dispatch; restored pending intents must NOT be sent.
export function policy(obs, mem) {
  if (mem.terminal) return structuredClone(mem.terminal);
  try {
    if (!boundedId(obs.task?.id)) throw Error('explicit_task_id_required');
    const p = request(obs.task?.params), scope = context(obs), current = totals(obs.handoff.inventory);
    if (mem.scope && (!same(mem.scope, scope) || !same(mem.request, p))) throw Error('custody_or_request_changed');
    const key = JSON.stringify([p.item, {}]);
    // mc.give selects by resource ID, not component identity. Refuse mixed/custom
    // target stock altogether rather than assuming which stack native give picks.
    if (obs.handoff.inventory.some(s => s.item === p.item && Object.keys(s.components).length)) throw Error('unavailable: custom_target_stack');
    if (mem.pending) {
      if (obs.now - mem.pending.at > 10000) throw Error('uncertain_receipt: deadline');
      if (!obs.act) return {}; // No second give; expiry latches unknown.
      if (obs.act.tag !== mem.pending.tag) throw Error('uncertain_receipt: wrong_action');
      const { tag, ...receipt } = obs.act;
      validateReceipt(receipt, 'mc.give');
      const e = receipt.evidence;
      if (receipt.status !== 'done' || receipt.code !== 'given' || e.item !== p.item
        || e.given !== mem.pending.count) throw Error('uncertain_receipt: not_exact_given');
      if (obs.observedAt <= mem.pending.at) throw Error('uncertain_receipt: fresh_post_observation_required');
      const expected = { ...mem.baseline };
      expected[key] -= e.given;
      if (!expected[key]) delete expected[key];
      if (!same(expected, current) || (current[key] ?? 0) < p.reserve) throw Error('uncertain_receipt: inventory_conservation');
      return terminal(mem, { done: true, evidence: { item: p.item, given: e.given,
        reserve: current[key] ?? 0, outcome: 'fixture_or_host_observed', physical: false } });
    }
    if (obs.act) throw Error('unavailable: unrelated_receipt');
    const surplus = (current[key] ?? 0) - p.reserve;
    if (surplus <= 0) return terminal(mem, { failed: 'no_surplus' });
    // Requested count is a maximum. A single exact bounded give preserves reserve.
    const count = Math.min(p.count, surplus);
    const payload = { body: obs.body, deadline_s: 10, args: { item: p.item, count } };
    validateContract(payload, 'ops/mc.give.json');
    mem.scope = scope; mem.request = structuredClone(p); mem.baseline = current;
    mem.pending = { tag: `${obs.task.id}:give`, count, at: obs.observedAt };
    return { act: { op: 'mc.give', tag: mem.pending.tag, payload } };
  } catch (error) {
    return terminal(mem, { failed: error.message, ...(mem.pending ? { unknown: true } : {}) });
  }
}

// Lifecycle controls are trusted host events, not owner/model prose. They retire
// the policy before the host awaits Stop; no receipt can subsequently revive it.
export function retire(mem, reason = 'stop') {
  return terminal(mem, { failed: reason, ...(mem.pending ? { unknown: true } : {}) });
}
