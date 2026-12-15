// Pure Minecraft material-pattern survey. The host supplies authoritative snapshots
// and explicit signatures; a candidate is not a structure, path or permission.
export const SURVEY_LIMITS = Object.freeze({
  blocks: 4096, signatures: 16, cells: 64, offset: 32,
  candidates: 256, ageMs: 5000,
});
const axes = ['x', 'y', 'z'];
const scopeKeys = ['app', 'owner', 'body', 'world', 'stopEpoch', 'presenceEpoch'];
const key = p => `${p.x},${p.y},${p.z}`;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const label = x => typeof x === 'string' && x.length > 0 && x.length <= 128;
const material = x => typeof x === 'string' && x.length <= 128 && /^minecraft:[a-z0-9_]+$/.test(x);
const integer = x => Number.isSafeInteger(x);
function refuse(code) { throw new TypeError(`landmark_survey:${code}`); }
function position(p, offset = false) {
  return record(p) && axes.every(a => integer(p[a]) && Math.abs(p[a]) <=
    (offset ? SURVEY_LIMITS.offset : a === 'y' ? 2048 : 30_000_000));
}
function boundedArray(value, max, code, min = 0) {
  if (!Array.isArray(value) || value.length < min || value.length > max) refuse(code);
}

/**
 * surveyLandmarks(snapshot, context, signatures) -> { observedAt, candidates }
 * snapshot: { app, owner, body, world, stopEpoch, presenceEpoch, observedAt,
 *             blocks: [{ pos: {x,y,z}, name: 'minecraft:...' | null }] }
 * context: same scope fields plus now (integer host milliseconds).
 * signatures: [{ id, cells: [{ offset: {x,y,z}, name: 'minecraft:...' }] }]
 * Offsets are literal, not rotated or completed. Missing/null cells are unknown,
 * never air. Same-material duplicate snapshot cells are idempotent; conflicts
 * reject the whole survey. Invalid input never produces partial candidates.
 * Inputs must be host-owned plain data, not model assertions of visibility.
 */
export function surveyLandmarks(snapshot, context, signatures) {
  if (!record(snapshot) || !record(context)) refuse('invalid_context');
  for (const k of scopeKeys) {
    if (!label(context[k]) || !label(snapshot[k])) refuse('invalid_context');
    if (snapshot[k] !== context[k]) refuse('foreign_context');
  }
  if (!integer(context.now) || context.now < 0 || !integer(snapshot.observedAt) ||
      snapshot.observedAt < 0 || snapshot.observedAt > context.now ||
      context.now - snapshot.observedAt > SURVEY_LIMITS.ageMs) refuse('stale_context');
  boundedArray(snapshot.blocks, SURVEY_LIMITS.blocks, 'invalid_blocks');
  boundedArray(signatures, SURVEY_LIMITS.signatures, 'invalid_signatures', 1);
  const blocks = new Map();
  for (const b of snapshot.blocks) {
    if (!record(b) || !position(b.pos) || !(b.name === null || material(b.name))) refuse('invalid_block');
    const k = key(b.pos);
    if (blocks.has(k) && blocks.get(k).name !== b.name) refuse('conflicting_cell');
    blocks.set(k, { pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z }, name: b.name });
  }
  const ids = new Set();
  const patterns = [];
  for (const s of signatures) {
    if (!record(s) || !label(s.id) || ids.has(s.id)) refuse('invalid_signature_id');
    ids.add(s.id);
    boundedArray(s.cells, SURVEY_LIMITS.cells, 'invalid_signature_cells', 1);
    const offsets = new Set();
    const cells = [];
    for (const c of s.cells) {
      if (!record(c) || !position(c.offset, true) || !material(c.name)) refuse('invalid_signature_cell');
      const k = key(c.offset);
      if (offsets.has(k)) refuse('duplicate_signature_cell');
      offsets.add(k);
      cells.push({ offset: { x: c.offset.x, y: c.offset.y, z: c.offset.z }, name: c.name });
    }
    // Candidate positions must themselves be explicit observed signature cells.
    if (!offsets.has('0,0,0')) refuse('missing_signature_origin');
    // A canonical reference cell makes signature-cell permutations immaterial.
    cells.sort((a, b) => comparePos(a.offset, b.offset));
    patterns.push({ id: s.id, cells });
  }
  const candidates = [];
  for (const { id, cells } of patterns) {
    const first = cells[0];
    for (const b of blocks.values()) {
      if (b.name !== first.name) continue;
      const pos = Object.fromEntries(axes.map(a => [a, (b.pos[a] - first.offset[a]) || 0]));
      if (!position(pos)) continue;
      if (!cells.every(c => {
        const p = Object.fromEntries(axes.map(a => [a, pos[a] + c.offset[a]]));
        return position(p) && blocks.get(key(p))?.name === c.name;
      })) continue;
      if (candidates.length === SURVEY_LIMITS.candidates) refuse('too_many_candidates');
      candidates.push({ signature: id, pos, observedAt: snapshot.observedAt });
    }
  }
  candidates.sort((a, b) => (a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0) || comparePos(a.pos, b.pos));
  return { observedAt: snapshot.observedAt, candidates };
}
function comparePos(a, b) { return a.x - b.x || a.y - b.y || a.z - b.z; }
