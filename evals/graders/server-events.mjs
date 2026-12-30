// Offline fixture graders, adapted from macromackie-minecraft-lab trial helpers
// (require-craft, same-position, count-stone-pickups) at 7e58c84d.
// These records are NOT the Paper audit-log schema or a world-state scorer.
// Input: ordered {id, actor, connection, policyRevision, kind, payload} records.
// Binding fields are nonempty strings; id is a nonnegative safe integer.
// Trust in the server producer is a caller prerequisite, not established here.
const bindingFields = ['actor', 'connection', 'policyRevision'];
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
function validate(events, singleBinding = true) {
  if (!Array.isArray(events)) throw new TypeError('Expected events array');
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

/** Exact integer block coordinates, never rounding, coercing or tolerating gaps. */
export function samePosition(value, other) {
  return object(value) && object(other) && ['x', 'y', 'z'].every(axis =>
    Number.isSafeInteger(value[axis]) && value[axis] === other[axis]);
}

/** Split a session before grading; preserve first-seen binding and event order.
 * Returns copies, so modifying a report cannot modify the input fixture.
 * Empty streams produce no groups. Missing bindings fail rather than forming an
 * "unknown" group. JSON tuple keys avoid delimiter collisions.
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
 * Fixture kinds/payloads retain the source trial vocabulary:
 * stone_broken: {block:'stone', item:'cobblestone', dropIds:[id], count:1}
 * cobblestone_collected: {item:'cobblestone', dropIds:[id], count:1, total:1}
 * Both kinds have the minecraft.survival. prefix. A server stone_broken record
 * attests natural origin; command/player drops have no such origin. Each drop
 * represents one item, can be introduced once and collected once, in order.
 * Unrelated kinds do not contribute but MUST share the binding too.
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
        || !Array.isArray(dropIds) || dropIds.length === 0 || count !== dropIds.length) {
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

/** Require an observed one-item craft at a table placed earlier by this binding.
 * Crafted payload: {item, recipe:'minecraft:'+item, count:1,
 * inventoryBefore:0, inventoryAfter:1, position:{x,y,z}}.
 * table_placed payload: {position:{x,y,z}}; same minecraft.survival. prefix.
 * Returns a detached copy of the first matching craft, or throws on absence.
 * No client intent, inventory snapshot, generated table or foreign placement
 * substitutes for these server events. The fixture must describe the complete
 * relevant table history (not an arbitrarily pruned trace).
 */
export function requireCraft(events, item) {
  validate(events);
  if (!text(item) || item.includes(':')) throw new TypeError('Expected unnamespaced item');
  for (const event of events) {
    if (event.kind !== 'minecraft.survival.crafted' || event.payload.item !== item) continue;
    const p = event.payload;
    if (p.recipe !== `minecraft:${item}` || p.count !== 1
        || p.inventoryBefore !== 0 || p.inventoryAfter !== 1) continue;
    const placed = events.some(candidate => candidate.kind === 'minecraft.survival.table_placed'
      && candidate.id < event.id && samePosition(candidate.payload.position, p.position));
    if (placed) return structuredClone(event);
  }
  throw new Error(`No ${item} craft at this binding's placed table`);
}
