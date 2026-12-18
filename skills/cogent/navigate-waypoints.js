// Explicit endpoint sequence only; no discovery, path or traversal witness.
import { contract, validate } from './schema.mjs';
import { routeContext, insideClaim } from './worksites.mjs';
export const waypointParams = {
  type: 'object', additionalProperties: false, required: ['world', 'waypoints'],
  properties: {
    world: { type: 'string', minLength: 1, maxLength: 256 },
    waypoints: { type: 'array', minItems: 1, maxItems: 32, items: contract('defs.json').$defs.pos },
  },
};
const scope = obs => ({ app: obs.app, body: obs.body, owner: obs.owner.player,
  world: obs.world, stop: obs.owner.stop_epoch, presence: obs.owner.presence_epoch, claim: obs.claim });
export function admit(obs, mem) {
  const error = routeContext(obs);
  if (error) return { failed: error };
  try { validate(obs.task.params, waypointParams, { root: contract('defs.json') }); }
  catch { return { failed: 'invalid_waypoints: explicit world and 1..32 complete destinations required' }; }
  if (obs.task.params.world !== obs.world) return { failed: 'foreign_waypoints: world mismatch' };
  if (mem.params && JSON.stringify(mem.params) !== JSON.stringify(obs.task.params)) return { failed: 'target_changed: waypoint list changed' };
  if (mem.scope && JSON.stringify(mem.scope) !== JSON.stringify(scope(obs))) return { failed: 'custody_changed: waypoint navigation cancelled' };
  if (obs.bodyTask !== null) return { failed: 'custody_changed: body busy' };
  if (obs.task.params.waypoints.some(p => !insideClaim(obs.claim, p))) return { failed: 'not_in_claim: waypoint outside current claim' };
  const target = obs.task.params.waypoints[mem.index ?? 0];
  if (target && obs.observedBlocks.some(b => ['x','y','z'].every(k => b.pos[k] === target[k]) && b.name !== 'minecraft:air')) return { failed: 'target_changed: observed waypoint occupied' };
  return {};
}
export function beforeDispatch(obs, mem) {
  const guard = admit(obs, mem);
  if (!guard.failed && mem.pending && obs.now > mem.pending.deadline) return { failed: 'stale_observation: dispatch deadline expired' };
  if (!guard.failed && mem.pending) {
    mem.pending.sequence = obs.observedSequence;
    mem.pending.at = obs.observedAt;
  }
  return guard;
}
const near = (a, b) => !!a && Math.hypot(...['x','y','z'].map(k => a[k] - b[k])) <= 1;
export function policy(obs, mem) {
  if (mem.terminal) return mem.terminal;
  const fail = reason => (mem.terminal = { failed: reason });
  const guard = admit(obs, mem);
  if (guard.failed) return fail(guard.failed);
  mem.params ??= structuredClone(obs.task.params);
  mem.scope ??= structuredClone(scope(obs));
  mem.index ??= 0;
  if (mem.pending) {
    const p = mem.pending, receipt = obs.act, target = mem.params.waypoints[mem.index];
    // Terminal CLI receipts are single-use. Missing, duplicate or late replies
    // are uncertainty, never permission to wait/reissue a physical operation.
    if (!receipt || receipt.tag !== p.tag || mem.used?.includes(receipt.tag)) return fail('uncertain_receipt: missing, duplicate or foreign receipt');
    if (obs.now > p.deadline) return fail('uncertain_receipt: late receipt');
    if (receipt.status !== 'done' || receipt.code !== 'arrived') return fail(`goto_failed: ${receipt.code ?? 'invalid receipt'}`);
    if (!Number.isSafeInteger(obs.observedSequence) || obs.observedSequence <= p.sequence || obs.observedAt < p.at) return fail('stale_observation: post-action state required');
    if (!near(receipt.evidence?.pos, target) || !near(obs.own.pos, target)) return fail('target_changed: fresh arrival not confirmed');
    (mem.used ??= []).push(receipt.tag);
    delete mem.pending;
    mem.index++;
  }
  const nextGuard = admit(obs, mem);
  if (nextGuard.failed) return fail(nextGuard.failed);
  if (mem.index === mem.params.waypoints.length) return (mem.terminal = { done: true });
  if (!Number.isSafeInteger(obs.observedSequence)) return fail('stale_observation: state sequence required');
  const tag = `${obs.task.id}:waypoint:${mem.index}:${obs.sequence}`;
  mem.pending = { tag, sequence: obs.observedSequence, at: obs.observedAt, deadline: obs.now + 60_000 };
  return { act: { kind: 'goto', ...mem.params.waypoints[mem.index], r: 1, timeout: 60, tag } };
}
