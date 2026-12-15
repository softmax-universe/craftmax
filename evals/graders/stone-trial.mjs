// Bounded offline stone-trial grader over authored server-event fixtures.
// Event vocabulary matches macromackie trial helpers (stone_broken /
// cobblestone_collected / table_placed / crafted) plus the idea-142 binding
// {actor, connection, policyRevision}. This is not a Paper producer, audit-log
// schema, adapter emitter, or world-state scorer. A missing real event
// producer stays unknown; fixture grades are not physical proof.
const bindingFields = ['actor', 'connection', 'policyRevision'];
const MAX_EVENTS = 256;
const MAX_DROP_IDS = 16;
const MIN_NATURAL_COBBLE = 11;
const CRAFT_ITEMS = Object.freeze(['stone_pickaxe', 'furnace']);
const text = value => typeof value === 'string' && value.trim().length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function binding(event) {
  if (!object(event) || !bindingFields.every(field => text(event[field]))) {
    throw new Error('Missing actor/connection/policyRevision binding');
  }
  return Object.fromEntries(bindingFields.map(field => [field, event[field]]));
}
function bindingKey(event) {
  return JSON.stringify(bindingFields.map(field => binding(event)[field]));
}
// Plain JSON fixtures only: finite depth/nodes/text, including ignored fields.
// This also bounds structuredClone and rejects cycles/accessors before use.
function bounded(value, depth = 0, budget = {nodes: 0}, seen = new WeakSet()) {
  if (++budget.nodes > 4096 || depth > 8) throw new Error('Event stream exceeds bounded grader input');
  if (typeof value === 'string') {
    if (value.length > 1024) throw new Error('Event stream exceeds bounded grader input');
  } else if (value !== null && typeof value === 'object') {
    if (seen.has(value) || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype)) {
      throw new Error('Event stream exceeds bounded grader input');
    }
    seen.add(value);
    const keys = Object.keys(value);
    if (keys.length > 256) throw new Error('Event stream exceeds bounded grader input');
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (key.length > 1024 || !Object.hasOwn(descriptor, 'value')) {
        throw new Error('Event stream exceeds bounded grader input');
      }
      bounded(descriptor.value, depth + 1, budget, seen);
    }
  } else if (value !== null && !['number', 'boolean', 'undefined'].includes(typeof value)) {
    throw new Error('Event stream exceeds bounded grader input');
  }
}
function validate(events, singleBinding = true) {
  if (!Array.isArray(events)) throw new TypeError('Expected events array');
  if (events.length > MAX_EVENTS) throw new Error('Event stream exceeds bounded grader input');
  bounded(events);
  let previous = -1, key;
  for (const event of events) {
    const current = bindingKey(event);
    if (!Number.isSafeInteger(event.id) || event.id <= previous
        || !text(event.kind) || !object(event.payload)) {
      throw new Error('Expected ordered, unique event ids, kind and payload');
    }
    if (singleBinding && key !== undefined && current !== key) {
      throw new Error('Mixed actor/connection/policyRevision binding');
    }
    previous = event.id;
    key = current;
  }
}

/** Exact integer block coordinates. Never rounds, coerces, or tolerates gaps. */
export function samePosition(value, other) {
  return object(value) && object(other) && ['x', 'y', 'z'].every(axis =>
    Number.isSafeInteger(value[axis]) && value[axis] === other[axis]);
}

/** Split a session before grading. First-seen binding and event order are kept.
 * Returned groups are detached copies. Empty input yields no groups. Missing
 * bindings fail rather than forming an unknown group. JSON tuple keys avoid
 * delimiter collisions across actor/connection/policyRevision.
 */
export function groupEventsByBinding(events) {
  validate(events, false);
  const groups = new Map();
  for (const event of events) {
    const key = bindingKey(event);
    if (!groups.has(key)) groups.set(key, {binding: binding(event), events: []});
    groups.get(key).events.push(structuredClone(event));
  }
  return [...groups.values()];
}

/** Count cobblestone picked up from uniquely identified natural stone drops.
 * stone_broken: {block:'stone', item:'cobblestone', dropIds:[id], count}
 * cobblestone_collected: {item:'cobblestone', dropIds:[id], count, total}
 * Both kinds use the minecraft.survival. prefix. A stone_broken record is the
 * natural-origin attestation; /give and foreign-player drops have none. Each
 * drop id is introduced once and collected once, in that order. Unrelated
 * kinds do not contribute but must share the binding. Duplicate drop or event
 * ids are inflation and fail closed.
 */
export function countPickups(events) {
  validate(events);
  const origins = new Map();
  let collected = 0;
  for (const event of events) {
    const broken = event.kind === 'minecraft.survival.stone_broken';
    if (!broken && event.kind !== 'minecraft.survival.cobblestone_collected') continue;
    const {block, item, dropIds, count, total} = event.payload;
    if ((broken && block !== 'stone') || item !== 'cobblestone'
        || !Array.isArray(dropIds) || dropIds.length === 0 || dropIds.length > MAX_DROP_IDS
        || count !== dropIds.length) {
      throw new Error('Expected one cobblestone per natural stone drop');
    }
    for (const id of dropIds) {
      if (!text(id) || (broken ? origins.has(id) : origins.get(id) !== false)) {
        throw new Error('Pickup must match a unique natural stone drop');
      }
      origins.set(id, !broken);
    }
    if (!broken) {
      collected += dropIds.length;
      if (!Number.isSafeInteger(collected) || total !== collected) {
        throw new Error('Cobblestone totals do not match pickups');
      }
    }
  }
  return collected;
}

/** One-item craft at a table this binding placed earlier. Crafted payload:
 * {item, recipe:'minecraft:'+item, count:1, inventoryBefore:0, inventoryAfter:1,
 * position:{x,y,z}}. table_placed payload: {position:{x,y,z}}. Same
 * minecraft.survival. prefix. Returns a detached copy of the first matching
 * craft. Generated tables, later placements, and foreign-actor tables fail.
 */
export function requireCraft(events, item) {
  validate(events);
  return findCraft(events, item, events);
}

function findCraft(events, item, context) {
  if (!text(item) || item.includes(':')) throw new TypeError('Expected unnamespaced item');
  for (const event of events) {
    if (event.kind !== 'minecraft.survival.crafted' || event.payload.item !== item) continue;
    const p = event.payload;
    if (p.recipe !== `minecraft:${item}` || p.count !== 1
        || p.inventoryBefore !== 0 || p.inventoryAfter !== 1) continue;
    // The latest placement owns the table; a historical owned table cannot
    // survive a foreign replacement. Context supplies negative evidence only,
    // never positive craft/pickup joins across binding or revision boundaries.
    const placed = context.findLast(candidate => candidate.kind === 'minecraft.survival.table_placed'
      && candidate.id < event.id && samePosition(candidate.payload.position, p.position));
    if (placed && bindingKey(placed) === bindingKey(event)) return structuredClone(event);
  }
  throw new Error(`No ${item} craft at this binding's placed table`);
}

function craftPresent(events, item, context) {
  try {
    findCraft(events, item, context);
    return true;
  } catch (error) {
    if (error instanceof TypeError || !String(error.message).startsWith(`No ${item} craft`)) {
      throw error;
    }
    return false;
  }
}

/** Grade each binding independently. Policy swaps never join across revisions.
 * Direct helpers still reject mixed bindings. World-state scorers are unused.
 */
export function gradeStoneTrial(events) {
  return groupEventsByBinding(events).map(({binding: bound, events: rows}) => {
    const pickups = countPickups(rows);
    const crafts = Object.fromEntries(CRAFT_ITEMS.map(item => [item, craftPresent(rows, item, events)]));
    return {
      ...bound,
      pickups,
      crafts,
      passed: pickups >= MIN_NATURAL_COBBLE && CRAFT_ITEMS.every(item => crafts[item]),
      evidence: 'fixture-offline',
      producer: 'unknown',
    };
  });
}

export const STONE_TRIAL_BOUNDS = Object.freeze({
  maxEvents: MAX_EVENTS,
  maxDropIds: MAX_DROP_IDS,
  minNaturalCobble: MIN_NATURAL_COBBLE,
});
