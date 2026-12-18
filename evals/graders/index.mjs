// Trusted server-event checks supplement (never replace) world-state checks.
const text = value => typeof value === 'string' && value.length > 0;
export function binding(event) {
  if (!event || !['actor', 'connection', 'policyRevision'].every(k => text(event[k]))) return null;
  return {actor: event.actor, connection: event.connection, policyRevision: event.policyRevision};
}
const key = event => { const b = binding(event); return b && JSON.stringify(Object.values(b)); };
export function sameBinding(events) {
  return Array.isArray(events) && events.length > 0 && key(events[0]) !== null
    && events.every(e => key(e) === key(events[0]));
}
export function samePosition(a, b) {
  return !!a && !!b && text(a.world) && a.world === b.world
    && ['x', 'y', 'z'].every(k => Number.isInteger(a[k]) && a[k] === b[k]);
}
export function countPickups(events, item = 'minecraft:cobblestone') {
  if (!sameBinding(events)) return 0;
  return events.filter(e => e.type === 'pickup' && e.item === item && e.source === 'natural_stone'
    && Number.isSafeInteger(e.count) && e.count > 0).reduce((n, e) => n + e.count, 0);
}
export function requireCraft(events, item) {
  if (!sameBinding(events)) return false;
  return events.some((craft, index) => craft.type === 'craft' && craft.ownTable === true && craft.item === item
    && Number.isSafeInteger(craft.count) && craft.count > 0
    && events.slice(0, index).some(place => place.type === 'place'
      && place.block === 'minecraft:crafting_table' && samePosition(place.position, craft.position)
      // A later removal/replacement at the same position invalidates the placement.
      && !events.slice(events.indexOf(place) + 1, index).some(e =>
        ['place', 'break'].includes(e.type) && samePosition(e.position, place.position))));
}
export function gradeStoneTrial(events) {
  if (!sameBinding(events)) return {passed: false, pickups: 0, pickaxe: false, furnace: false};
  const pickups = countPickups(events);
  const pickaxe = requireCraft(events, 'minecraft:stone_pickaxe');
  const furnace = requireCraft(events, 'minecraft:furnace');
  return {...binding(events[0]), passed: pickups >= 11 && pickaxe && furnace, pickups, pickaxe, furnace};
}
export function gradeRevisions(events) {
  if (!Array.isArray(events) || events.some(e => !binding(e))) throw new TypeError('unbound server event');
  const groups = new Map();
  for (const event of events) {
    const k = key(event);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(event);
  }
  return [...groups.values()].map(gradeStoneTrial);
}
