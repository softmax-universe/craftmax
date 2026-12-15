// Offline trusted-authored event input, NOT a native adapter/wire format.
// See event-binding.README.md for the input contract and evidence boundary.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim().length > 0;
const integer = v => Number.isSafeInteger(v) && v >= 0;
const fields = ['session', 'actor', 'connection', 'policyRevision'];

function validateBinding(binding) {
  if (!object(binding) || fields.some(k => !Object.hasOwn(binding, k) || !text(binding[k]))) {
    throw Error('missing or malformed event binding');
  }
}
const matches = (row, binding) => fields.every(k => row[k] === binding[k]);
const positive = n => Number.isSafeInteger(n) && n > 0;
const position = p => object(p) && ['x', 'y', 'z'].every(k => Object.hasOwn(p, k) && Number.isSafeInteger(p[k]));

/** Exact block coordinates, no rounding, coercion or missing-axis equality. */
export function samePosition(a, b) {
  return position(a) && position(b) && ['x', 'y', 'z'].every(k => a[k] === b[k]);
}

function validateRows(rows) {
  if (!Array.isArray(rows)) throw Error('events must be an array');
  const ids = new Set();
  for (const row of rows) {
    validateBinding(row);
    if (!text(row.id) || !integer(row.at) || !['pickup', 'place', 'craft'].includes(row.op) ||
        !object(row.args) || !object(row.result) || !text(row.result.status)) {
      throw Error('malformed event record');
    }
    // Reject duplicates before filtering: ambiguity must never be hidden by scope.
    if (ids.has(row.id)) throw Error(`duplicate event ID: ${row.id}`);
    ids.add(row.id);
  }
}

function pickups(rows, binding) {
  let count = 0;
  for (const row of rows) {
    const e = row.result.evidence;
    if (matches(row, binding) && row.op === 'pickup' && row.result.status === 'done' &&
        object(e) && e.item === 'minecraft:cobblestone' && positive(e.count) &&
        object(e.source) && e.source.kind === 'natural' && e.source.block === 'minecraft:stone') {
      count += e.count;
      if (!Number.isSafeInteger(count)) throw Error('pickup count overflow');
    }
  }
  return count;
}

/** Count only natural-stone cobblestone pickups for one complete binding. */
export function countPickups(rows, binding) {
  validateBinding(binding);
  validateRows(rows);
  return pickups(rows, binding);
}

const location = row => text(row.args.world) && position(row.args.pos);
const atLocation = (a, b) => location(a) && location(b) &&
  a.args.world === b.args.world && samePosition(a.args.pos, b.args.pos);

function craft(rows, binding, item) {
  return rows.some(row => {
    const e = row.result.evidence;
    if (!matches(row, binding) || row.op !== 'craft' || row.result.status !== 'done' ||
        !location(row) || !object(e) || e.item !== item || !positive(e.count) ||
        !object(e.table) || !text(e.table.placementId)) return false;
    const placed = rows.find(p => p.id === e.table.placementId);
    if (!placed || !matches(placed, binding) || placed.op !== 'place' ||
        placed.result.status !== 'done' || placed.args.block !== 'minecraft:crafting_table' ||
        placed.result.evidence?.source !== 'actor' || !atLocation(row, placed) || placed.at >= row.at) return false;
    // A newer/ambiguous placement (including foreign/generated) invalidates the
    // old table provenance. Never cherry-pick an earlier owned table at this cell.
    return !rows.some(p => p !== placed && p.op === 'place' && p.result.status === 'done' &&
      atLocation(p, row) && p.at >= placed.at && p.at <= row.at);
  });
}

/** True only for a craft at a prior table placed by this same bound actor. */
export function requireCraft(rows, binding, item) {
  validateBinding(binding);
  validateRows(rows);
  if (!text(item)) throw Error('craft item required');
  return craft(rows, binding, item);
}

/** Grade a selected actor/session/connection, with policy revisions kept apart. */
export function gradeRevisions(rows, scope) {
  if (!object(scope) || ['actor', 'connection', 'session'].some(k => !text(scope[k]))) {
    throw Error('missing or malformed grade scope');
  }
  validateRows(rows);
  const selected = rows.filter(row => ['actor', 'connection', 'session'].every(k => row[k] === scope[k]));
  const revisions = [...new Set(selected.map(row => row.policyRevision))].sort();
  return revisions.map(policyRevision => {
    const binding = { actor: scope.actor, connection: scope.connection, session: scope.session, policyRevision };
    const cobblestone = pickups(rows, binding);
    const stonePickaxe = craft(rows, binding, 'minecraft:stone_pickaxe');
    const furnace = craft(rows, binding, 'minecraft:furnace');
    return { ...binding, cobblestone, stonePickaxe, furnace, passed: cobblestone >= 11 && stonePickaxe && furnace };
  });
}
