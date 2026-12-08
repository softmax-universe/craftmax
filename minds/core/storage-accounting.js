// Pure owner-wide accounting, inside core's recursively enforced purity boundary.
export const copy = v => JSON.parse(JSON.stringify(v));
export const keys = (v, required) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === required.length && required.every(k => Object.hasOwn(v, k));
export const positive = n => Number.isSafeInteger(n) && n > 0;
export const itemId = s => typeof s === 'string' && s.length <= 128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
export const point = p => keys(p, ['x', 'y', 'z']) && Object.values(p).every(Number.isSafeInteger)
  && Math.abs(p.x) <= 30000000 && Math.abs(p.z) <= 30000000 && p.y >= -2048 && p.y <= 2046;
export const coordinateKey = p => `${p.x},${p.y},${p.z}`;
export const total = (items, item) => items.filter(s => s.item === item).reduce((n, s) => n + s.count, 0);
export const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object'
  ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
export const same = (a, b) => canonical(a) === canonical(b);

export function observedItems(items, slots, limits) {
  return Array.isArray(items) && items.length <= slots && new Set(items.map(s => s?.slot)).size === items.length
    && items.every(s => keys(s, ['slot', 'item', 'count']) && Number.isSafeInteger(s.slot) && s.slot >= 0 && s.slot < slots
      && itemId(s.item) && positive(s.count) && s.count <= (limits[s.item] ?? 1));
}
export function inventory(items, capacity, limits) {
  return Array.isArray(items) && items.length <= capacity && items.every(s => keys(s, ['item', 'count'])
    && itemId(s.item) && positive(s.count) && s.count <= (limits[s.item] ?? 1));
}
export function observe(index, container, items, limits) {
  if (!observedItems(items, container.slots, limits)) throw TypeError('invalid container observation');
  // Explicit projection: evidence/sign/name/labels can never become keys or memory.
  index[coordinateKey(container.pos)] = {pos: copy(container.pos), slots: container.slots,
    items: items.map(({slot, item, count}) => ({slot, item, count})).sort((a, b) => a.slot - b.slot)};
}
export function available(memory, item) {
  const stock = memory.sources.reduce((n, c) => n + total(memory.index[coordinateKey(c.pos)]?.items ?? [], item), 0);
  return stock - Object.values(memory.reservations).reduce((n, rows) => n + (rows.find(r => r.item === item)?.count ?? 0), 0);
}
export function reserve(memory, id, supplies) {
  if (Object.hasOwn(memory.reservations, id) || !Array.isArray(supplies) || !supplies.length || supplies.length > 16
    || new Set(supplies.map(s => s?.item)).size !== supplies.length
    || !supplies.every(s => keys(s, ['item', 'count']) && itemId(s.item) && positive(s.count)
      && s.count <= 3456 && Object.hasOwn(memory.stackLimits, s.item) && available(memory, s.item) >= s.count)) return false;
  memory.reservations[id] = copy(supplies);
  return true;
}
export function route(memory, kind, item, count, blockedStores = []) {
  const containers = kind === 'mc.take' ? memory.sources : memory.destinations;
  for (const c of containers) {
    if (kind === 'mc.store' && blockedStores.some(s => s.item === item && coordinateKey(s.pos) === coordinateKey(c.pos))) continue;
    const view = memory.index[coordinateKey(c.pos)];
    if (!view) continue;
    const room = kind === 'mc.take' ? total(view.items, item)
      : (view.slots - view.items.length) * memory.stackLimits[item]
        + view.items.filter(s => s.item === item).reduce((n, s) => n + memory.stackLimits[item] - s.count, 0);
    if (room > 0) return {pos: copy(c.pos), count: Math.min(count, room, memory.stackLimits[item])};
  }
  return null;
}

// Fixed baselines + ALL current holdings, not receipt sums. Fail closed on any
// unexplained delta, including unrelated materials or movement between chests.
export function reconcile(memory, job, cargo) {
  const materials = new Set([...job.supplies.map(s => s.item), ...cargo.map(s => s.item),
    ...Object.values(job.baseline).flatMap(v => v.items.map(s => s.item)),
    ...Object.values(memory.index).flatMap(v => v.items.map(s => s.item))]);
  const sourceKeys = new Set(memory.sources.map(c => coordinateKey(c.pos)));
  const ledger = [];
  for (const item of materials) {
    let taken = 0, stored = 0;
    for (const [key, before] of Object.entries(job.baseline)) {
      const delta = total(memory.index[key].items, item) - total(before.items, item);
      if (sourceKeys.has(key)) { if (delta > 0) return null; taken -= delta; }
      else { if (delta < 0) return null; stored += delta; }
    }
    const intendedCount = job.supplies.find(s => s.item === item)?.count ?? 0;
    if (taken > intendedCount || stored > taken || total(cargo, item) !== taken - stored) return null;
    const old = job.ledger.find(s => s.item === item);
    const priorTaken = old?.confirmedTaken ?? 0, priorStored = old?.confirmedStored ?? 0;
    const mutation = job.mutation;
    const takeDelta = taken - priorTaken, storeDelta = stored - priorStored;
    if (takeDelta < 0 || storeDelta < 0) return null;
    if (takeDelta || storeDelta) {
      if (!mutation || mutation.item !== item || (mutation.kind === 'mc.take' ? storeDelta !== 0 || takeDelta > mutation.count
        : takeDelta !== 0 || storeDelta > mutation.count)) return null;
      if (mutation.actual !== null && (mutation.kind === 'mc.take' ? takeDelta : storeDelta) !== mutation.actual) return null;
      // A receipt may be missing, but an effect must be at the dispatched coordinate.
      const target = coordinateKey(mutation.pos);
      for (const [key, view] of Object.entries(memory.index)) {
        const previous = job.observed[key];
        if (key !== target && total(view.items, item) !== total(previous.items, item)) return null;
      }
    } else if (mutation?.item === item && mutation.actual !== null && mutation.actual !== 0) return null;
    if (intendedCount) ledger.push({item, intendedCount, confirmedTaken: taken, confirmedStored: stored});
  }
  return ledger;
}