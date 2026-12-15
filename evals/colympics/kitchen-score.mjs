// Offline observer reducer only; no executor, item recipes or live event integration.
export const UPSTREAM_REVISION = '736906bc661d367a6406601f13cbae9d678f955e';
export const MAX_ORDERS = 128;
export const MAX_EVIDENCE = 2048;
export const MAX_INPUT_BYTES = 1024 * 1024;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v, names) => object(v) && Object.keys(v).length === names.length && names.every(k => Object.hasOwn(v, k));
const integer = (v, lo = 0, hi = 12000) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const id = v => typeof v === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(v);
const colors = ['red', 'blue', 'lime'];
const result = (status, reason, served = null, required = null, missed = null) => ({
  version: 1, event: 'kitchen', status, completed: status === 'complete', reason,
  served, required, missed, physicalExecution: 'unverified'
});
const invalid = reason => result('invalid', reason);
const unknown = reason => result('unknown', reason);

/** The caller supplies trust out of band, not from a label inside input JSON.
 * One invocation grades one original Puzzle service/level, not the three-level match.
 * Evidence must be a complete ordered observer stream from reset through final.
 */
export function scoreKitchen(contract, evidence, trust) {
  // Bound the plain JSON representation, including unexpected fields. Cyclic/non-JSON
  // objects are not an observation format; validators below also reject sparse slots.
  try {
    if (Buffer.byteLength(JSON.stringify({contract, evidence}) ?? '') > MAX_INPUT_BYTES) return invalid('input_cap');
  } catch { return invalid('non_json_input'); }
  if (!object(contract)) return invalid('malformed_contract');
  if (contract.mode !== 'puzzle-station-v1' || contract.revision !== UPSTREAM_REVISION)
    return result('unsupported', 'unknown_task_semantics');
  const fields = ['version', 'event', 'mode', 'revision', 'runId', 'worldId', 'courseId',
    'level', 'actors', 'readerId', 'startTick', 'deadlineTick', 'orders'];
  if (!keys(contract, fields) || contract.version !== 1 || contract.event !== 'kitchen' ||
      !['runId', 'worldId', 'courseId', 'readerId'].every(k => id(contract[k])) ||
      !integer(contract.level, 1, 3) || contract.startTick !== 0 ||
      !integer(contract.deadlineTick, 1) || !Array.isArray(contract.actors) ||
      contract.actors.length < 1 || contract.actors.length > 4 ||
      !Array.isArray(contract.orders) || contract.orders.length > MAX_ORDERS) return invalid('malformed_contract');
  const actors = new Map(), connections = new Set();
  for (const a of contract.actors) {
    if (!keys(a, ['actorId', 'connectionId']) || !id(a.actorId) || !id(a.connectionId) ||
        actors.has(a.actorId) || connections.has(a.connectionId)) return invalid('malformed_actors');
    actors.set(a.actorId, a.connectionId); connections.add(a.connectionId);
  }
  if (!actors.has(contract.readerId)) return invalid('unknown_reader');
  const orders = new Map();
  for (const o of contract.orders) {
    if (!keys(o, ['orderId', 'color', 'openedTick', 'deadlineTick']) || !id(o.orderId) ||
        orders.has(o.orderId) || !colors.slice(0, Math.min(3, contract.level + 1)).includes(o.color) ||
        !integer(o.openedTick) || !integer(o.deadlineTick) ||
        o.deadlineTick !== o.openedTick + 400 - 45 * contract.level + 20 * colors.indexOf(o.color))
      return invalid('malformed_orders');
    orders.set(o.orderId, o);
  }
  if (!keys(trust, ['source', 'runId', 'worldId', 'courseId', 'actors']) || trust.source !== 'trusted-station' ||
      ['runId', 'worldId', 'courseId'].some(k => trust[k] !== contract[k]) ||
      !Array.isArray(trust.actors) || trust.actors.length !== actors.size) return unknown('missing_trusted_binding');
  const trustedActors = new Set();
  for (const a of trust.actors) {
    if (!keys(a, ['actorId', 'connectionId']) || actors.get(a.actorId) !== a.connectionId || trustedActors.has(a.actorId))
      return unknown('missing_trusted_binding');
    trustedActors.add(a.actorId);
  }
  if (!Array.isArray(evidence) || evidence.length < 2) return unknown('missing_evidence');
  if (evidence.length > MAX_EVIDENCE) return invalid('evidence_cap');
  const base = ['eventId', 'seq', 'tick', 'source', 'runId', 'worldId', 'courseId', 'kind'];
  const extras = {initial: ['complete', 'stock', 'window'], final: ['complete', 'stock', 'window'],
    order: ['orderId'], prep: ['actorId', 'connectionId', 'tokenId', 'color'],
    deposit: ['actorId', 'connectionId', 'tokenId'], collect: ['actorId', 'connectionId', 'tokenId'],
    serve: ['actorId', 'connectionId', 'tokenId', 'orderId']};
  const stock = new Map(), tokens = new Map(), active = new Map(), opened = new Set(), ids = new Set();
  let window = null, served = 0, missed = 0, tick = 0, finished = false, menuTick = 0;
  const solo = actors.size === 1, required = 1 + contract.level;
  const snapshotMatches = e => {
    if (e.complete !== true || !Array.isArray(e.stock) || e.stock.length !== stock.size || e.stock.length > 4 || e.window !== window) return false;
    const seen = new Set();
    for (const s of e.stock) {
      if (!keys(s, ['actorId', 'tokenId']) || !id(s.actorId) || !id(s.tokenId) ||
          !stock.has(s.actorId) || seen.has(s.actorId) || stock.get(s.actorId) !== s.tokenId) return false;
      seen.add(s.actorId);
    }
    return true;
  };
  for (let i = 0; i < evidence.length; i++) {
    const e = evidence[i];
    if (!object(e) || !Object.hasOwn(extras, e.kind) || !keys(e, [...base, ...extras[e.kind]]) ||
        !id(e.eventId) || ids.has(e.eventId) || e.seq !== i || !integer(e.tick) || e.tick < tick ||
        e.source !== trust.source || ['runId', 'worldId', 'courseId'].some(k => e[k] !== contract[k]))
      return invalid('malformed_or_foreign_evidence');
    ids.add(e.eventId); tick = e.tick;
    if (tick > contract.deadlineTick) return invalid('out_of_window');
    // menu() fills all vacant slots synchronously at reset, service and expiry.
    // Freeze observed random choices, but never allow omitted menu calls to hide misses.
    if (i > 0 && served < required && missed < 3) {
      if (active.size < contract.level && tick !== menuTick) return unknown('missing_menu');
      const expiry = Math.min(...[...active.values()].map(o => o.deadlineTick));
      if (expiry <= tick) {
        if (tick !== expiry) return unknown('missing_expiry_menu');
        for (const [key, o] of active) if (o.deadlineTick === expiry) { active.delete(key); missed++; }
        menuTick = expiry;
      }
      if (missed < 3 && active.size < contract.level && e.kind !== 'order') return unknown('missing_menu');
    }
    if (i === 0) {
      if (e.kind !== 'initial' || tick !== 0 || !snapshotMatches(e)) return invalid('nonempty_or_missing_reset');
      continue;
    }
    if (e.kind === 'initial') return invalid('duplicate_reset');
    if (e.kind === 'final') {
      if (i !== evidence.length - 1 || !snapshotMatches(e)) return invalid('contradictory_final');
      finished = true; continue;
    }
    if (served >= required || missed >= 3) return invalid('events_after_terminal');
    if (e.kind === 'order') {
      const o = orders.get(e.orderId);
      if (!o || opened.has(e.orderId) || o.openedTick !== tick || tick !== menuTick || active.size >= contract.level ||
          [...active.values()].some(a => a.color === o.color)) return invalid('contradictory_order');
      opened.add(e.orderId); active.set(e.orderId, o); continue;
    }
    if (actors.get(e.actorId) !== e.connectionId || !id(e.tokenId)) return invalid('actor_connection_mismatch');
    const prepActor = e.actorId === contract.readerId || solo;
    const serviceActor = e.actorId !== contract.readerId || solo;
    if (e.kind === 'prep') {
      if (!prepActor || !colors.includes(e.color) || tokens.has(e.tokenId)) return invalid('invalid_prep');
      // Upstream station selection replaces that actor's stock, rather than adding a yield.
      stock.set(e.actorId, e.tokenId); tokens.set(e.tokenId, e.color);
    } else if (e.kind === 'deposit') {
      if (!prepActor || window !== null || stock.get(e.actorId) !== e.tokenId) return invalid('invalid_deposit');
      stock.delete(e.actorId); window = e.tokenId;
    } else if (e.kind === 'collect') {
      if (!serviceActor || window !== e.tokenId) return invalid('invalid_collect');
      stock.set(e.actorId, window); window = null;
    } else if (e.kind === 'serve') {
      const o = active.get(e.orderId);
      if (!serviceActor || stock.get(e.actorId) !== e.tokenId || !o || tokens.get(e.tokenId) !== o.color)
        return invalid('wrong_meal_or_stock');
      stock.delete(e.actorId); active.delete(e.orderId); served++; menuTick = tick;
    }
  }
  if (!finished) return unknown('missing_final');
  // A declared order omitted from the complete stream is missing evidence, not an idle success.
  if (opened.size !== orders.size) return unknown('missing_orders');
  return result(served >= required && missed < 3 ? 'complete' : 'incomplete',
    missed >= 3 ? 'three_missed_orders' : served >= required ? 'service_finished' : 'service_incomplete', served, required, missed);
}
