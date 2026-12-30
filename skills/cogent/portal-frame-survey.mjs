// Offline, read-only geometry/material report. No IO, registry or action policy.
export const MAX_SNAPSHOT_AGE_MS = 5_000;
export const MAX_SNAPSHOT_CELLS = 4_096;
const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
const AXES = ['x', 'y', 'z'];
const key = p => AXES.map(k => p[k]).join(',');
const reject = reason => { throw new TypeError(`portal_frame_survey: ${reason}`); };
function object(value, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      required.some(k => !Object.hasOwn(value, k)) ||
      Object.keys(value).some(k => ![...required, ...optional].includes(k))) reject('invalid shape');
}
function identity(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 256) reject('invalid owner/world identity');
}
function point(p) {
  object(p, AXES);
  if (!AXES.every(k => Number.isSafeInteger(p[k]))) reject('unsafe cell coordinates');
  // Same broad coordinate envelope as the wire position contract; not a claim,
  // world-height, reachability or dimension inference.
  if (Math.abs(p.x) > 30_000_000 || Math.abs(p.z) > 30_000_000 || p.y < -2048 || p.y > 2048) reject('cell outside supported envelope');
}
function scope(value, expected) {
  identity(value.owner); identity(value.world);
  if (value.owner !== expected.owner || value.world !== expected.world) reject('foreign owner/world context');
}

/**
 * Survey one explicit vanilla vertical rectangle. origin is the minimum-axis,
 * bottom INTERIOR cell; width/height are interior dimensions (2..21 / 3..21).
 * Snapshot cells are current host observations, never memory or inferred air.
 * Throws on malformed, ambiguous, conflicting, stale or foreign input.
 */
export function surveyPortalFrame(candidate, snapshot, context) {
  object(context, ['owner', 'world', 'now']);
  identity(context.owner); identity(context.world);
  if (!Number.isSafeInteger(context.now) || context.now < 0) reject('invalid current clock');
  object(candidate, ['owner', 'world', 'origin', 'axis', 'width', 'height']);
  scope(candidate, context); point(candidate.origin);
  if (!['x', 'z'].includes(candidate.axis) ||
      !Number.isSafeInteger(candidate.width) || candidate.width < 2 || candidate.width > 21 ||
      !Number.isSafeInteger(candidate.height) || candidate.height < 3 || candidate.height > 21) reject('unsupported rectangle');
  object(snapshot, ['owner', 'world', 'observedAt', 'blocks']);
  scope(snapshot, context);
  if (!Number.isSafeInteger(snapshot.observedAt) || snapshot.observedAt < 0 ||
      snapshot.observedAt > context.now || context.now - snapshot.observedAt > MAX_SNAPSHOT_AGE_MS) reject('stale snapshot');
  if (!Array.isArray(snapshot.blocks) || snapshot.blocks.length > MAX_SNAPSHOT_CELLS) reject('unbounded snapshot');
  const seen = new Map();
  for (const cell of snapshot.blocks) {
    object(cell, ['pos', 'name']); point(cell.pos);
    if (cell.name !== null && (typeof cell.name !== 'string' || cell.name.length > 256 ||
        !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(cell.name))) reject('invalid observed material');
    const k = key(cell.pos);
    if (seen.has(k) && seen.get(k) !== cell.name) reject('conflicting observations');
    seen.set(k, cell.name);
  }
  const at = (u, v) => {
    const pos = { ...candidate.origin, [candidate.axis]: candidate.origin[candidate.axis] + u, y: candidate.origin.y + v };
    point(pos); return pos;
  };
  const frame = { verifiedObsidian: [], missing: [], wrongMaterial: [], unknown: [] };
  const corners = { verifiedObsidian: [], missing: [], wrongMaterial: [], unknown: [] };
  const interior = { air: [], occupied: [], unknown: [] };
  const material = (pos, group) => {
    const name = seen.get(key(pos));
    if (name == null) group.unknown.push(pos);
    else if (name === 'minecraft:obsidian') group.verifiedObsidian.push(pos);
    else if (AIR.has(name)) group.missing.push(pos);
    else group.wrongMaterial.push({ pos, name });
  };
  const { width, height } = candidate;
  for (let u = -1; u <= width; u++) {
    for (let v = -1; v <= height; v++) {
      const pos = at(u, v), side = u === -1 || u === width, end = v === -1 || v === height;
      if (side && end) material(pos, corners); // Vanilla corners are optional.
      else if (side || end) material(pos, frame);
      else {
        const name = seen.get(key(pos));
        if (name == null) interior.unknown.push(pos);
        else if (AIR.has(name)) interior.air.push(pos);
        else interior.occupied.push({ pos, name });
      }
    }
  }
  return {
    evidence: 'offline-observed-snapshot',
    owner: context.owner, world: context.world, observedAt: snapshot.observedAt,
    candidate: { origin: { ...candidate.origin }, axis: candidate.axis, width, height },
    frame, corners, interior,
    // Only non-corner observed obsidian completeness; NOT an activation verdict.
    frameComplete: frame.missing.length === 0 && frame.wrongMaterial.length === 0 && frame.unknown.length === 0,
  };
}
