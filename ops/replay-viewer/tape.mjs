// Local world-tape viewer subset. No I/O, execution, transport or codec dependency.
export const LIMITS = Object.freeze({ bytes: 4 * 1024 * 1024, rowBytes: 1024 * 1024,
  rows: 10_000, cells: 65_536, actors: 128, poseEntries: 32_768, work: 500_000 });
export class TapeError extends Error {
  constructor(code) { super(`World tape refused: ${code}`); this.name = 'TapeError'; this.code = code; }
}
const fail = code => { throw new TapeError(code); };
const integer = (n, min = -30_000_000, max = 30_000_000) => Number.isSafeInteger(n) && n >= min && n <= max;
const actorID = s => typeof s === 'string' && /^[ph]_[a-zA-Z0-9_-]{1,70}$/.test(s);
const blockID = s => typeof s === 'string' && /^minecraft:[a-z0-9_/.]{1,120}$/.test(s);
const uuid = s => typeof s === 'string' && /^action-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const statuses = new Set(['done', 'rejected', 'failed', 'cancelled', 'timed_out', 'error']);
// Deliberately small visual annotation subset, not a second wire schema.
const ops = new Set(['mc.goto', 'mc.look', 'mc.dig', 'mc.place', 'mc.stop', 'mc.query']);
const key = (x, y, z) => `${x},${y},${z}`;
const tapes = new WeakMap();
function exact(o, required, optional = []) {
  if (!o || Array.isArray(o) || typeof o !== 'object' ||
      required.some(k => !Object.hasOwn(o, k)) || Object.keys(o).some(k => !required.includes(k) && !optional.includes(k))) fail('fields');
}
function xyz(p) { exact(p, ['x', 'y', 'z']); if (!['x', 'y', 'z'].every(k => integer(p[k]))) fail('coordinates'); }
function list(a, max) { if (!Array.isArray(a) || a.length > max) fail('entries'); }

/** Parse complete UTF-8 NDJSON text, not gzip, wire/mind logs or arbitrary objects.
 * Limits can only be lowered. Parsed rows remain private to this module.
 */
export function parseTape(text, lower = {}) {
  const limits = { ...LIMITS };
  exact(lower, [], Object.keys(limits));
  for (const [k, v] of Object.entries(lower)) {
    if (!integer(v, 1, limits[k])) fail('limits');
    limits[k] = v;
  }
  if (typeof text !== 'string') fail('text');
  // Check code units before allocating a UTF-8 copy; byte and row budgets before JSON.parse.
  if (text.length > limits.bytes || new TextEncoder().encode(text).length > limits.bytes) fail('bytes');
  if (!text.length || !text.endsWith('\n')) fail('truncated');
  const rows = [], initial = new Map(), cells = new Set(), actors = new Set();
  const traces = new Set(), sequences = new Set();
  let work = 0, poseEntries = 0, last = -1, rank = -1, sameTime = new Set();
  const charge = (n = 1) => { work += n; if (work > limits.work) fail('work'); };
  const rememberActor = a => {
    if (!actorID(a)) fail('actor');
    actors.add(a); if (actors.size > limits.actors) fail('actors');
  };
  const rememberCell = k => { cells.add(k); if (cells.size > limits.cells) fail('cells'); };
  for (let start = 0; start < text.length;) {
    if (rows.length >= limits.rows) fail('rows');
    const end = text.indexOf('\n', start), line = text.slice(start, end);
    if (line.length > limits.rowBytes || new TextEncoder().encode(line).length > limits.rowBytes) fail('row_bytes');
    let r; try { r = JSON.parse(line); } catch { fail('json'); }
    charge(); start = end + 1;
    if (!r || typeof r !== 'object' || !integer(r.at, 0, Number.MAX_SAFE_INTEGER)) fail('timestamp');
    if (typeof r.type !== 'string') fail('unsupported');
    const order = { snapshot: 0, block: 1, poses: 2, action: 3 }[r.type];
    if (!Object.hasOwn({ snapshot: 0, block: 1, poses: 2, action: 3 }, r.type)) fail('unsupported');
    if (r.at < last || (r.at === last && order < rank)) fail('order');
    if (r.at !== last) sameTime = new Set();
    last = r.at; rank = order;
    if (!rows.length && r.type !== 'snapshot') fail('snapshot_first');
    if (r.type === 'snapshot') {
      if (rows.length) fail('duplicate_snapshot');
      exact(r, ['type', 'at', 'min', 'size', 'palette', 'runs']); xyz(r.min); xyz(r.size);
      let count = 1;
      for (const axis of ['x', 'y', 'z']) {
        if (r.size[axis] < 1 || !integer(r.min[axis] + r.size[axis] - 1)) fail('coordinates');
        count *= r.size[axis]; if (count > limits.cells) fail('cells');
      }
      list(r.palette, 256); list(r.runs, limits.cells);
      if (!r.palette.length || r.palette.some(b => !blockID(b)) || new Set(r.palette).size !== r.palette.length) fail('palette');
      let offset = 0;
      for (const run of r.runs) {
        if (!Array.isArray(run) || run.length !== 2 || !integer(run[0], 0, r.palette.length - 1) || !integer(run[1], 1, count) || offset + run[1] > count) fail('runs');
        charge(run[1]);
        for (let n = 0; n < run[1]; n++, offset++) {
          // x-fast, then z, then y. Explicit observed cells only; no inferred air.
          const x = r.min.x + offset % r.size.x;
          const z = r.min.z + Math.floor(offset / r.size.x) % r.size.z;
          const y = r.min.y + Math.floor(offset / (r.size.x * r.size.z));
          const k = key(x, y, z); initial.set(k, r.palette[run[0]]); rememberCell(k);
        }
      }
      if (offset !== count) fail('runs');
    } else if (r.type === 'block') {
      exact(r, ['type', 'at', 'x', 'y', 'z', 'block'], ['actor']);
      xyz({ x: r.x, y: r.y, z: r.z }); if (!blockID(r.block)) fail('block');
      if (Object.hasOwn(r, 'actor')) rememberActor(r.actor);
      const k = key(r.x, r.y, r.z);
      if (sameTime.has(k)) fail('duplicate_block');
      sameTime.add(k); rememberCell(k);
    } else if (r.type === 'poses') {
      exact(r, ['type', 'at', 'actors']); list(r.actors, limits.actors);
      if (sameTime.has('poses')) fail('duplicate_poses'); sameTime.add('poses');
      poseEntries += r.actors.length; if (poseEntries > limits.poseEntries) fail('pose_entries');
      const seen = new Set(); charge(r.actors.length);
      for (const a of r.actors) {
        exact(a, ['actor', 'x', 'y', 'z'], ['yaw', 'pitch']); rememberActor(a.actor);
        xyz({ x: a.x, y: a.y, z: a.z });
        if (seen.has(a.actor)) fail('duplicate_actor'); seen.add(a.actor);
        for (const angle of ['yaw', 'pitch']) if (Object.hasOwn(a, angle) &&
          (typeof a[angle] !== 'number' || !Number.isFinite(a[angle]) || Math.abs(a[angle]) > 10_000)) fail('angle');
      }
    } else {
      exact(r, ['type', 'at', 'trace', 'seq', 'receipt_seq', 'op', 'body', 'status']);
      if (!uuid(r.trace) || !integer(r.seq, 1, Number.MAX_SAFE_INTEGER) ||
          !integer(r.receipt_seq, r.seq + 1, Number.MAX_SAFE_INTEGER) || !ops.has(r.op) || !statuses.has(r.status)) fail('action');
      if (r.body !== null) rememberActor(r.body);
      if (traces.has(r.trace) || sequences.has(r.seq) || sequences.has(r.receipt_seq)) fail('duplicate_action');
      traces.add(r.trace); sequences.add(r.seq); sequences.add(r.receipt_seq);
    }
    rows.push(r);
  }
  const tape = Object.freeze({ frames: rows.length, actors: Object.freeze([...actors].sort()),
    start: rows[0].at, end: rows.at(-1).at });
  tapes.set(tape, { rows, initial });
  return tape;
}

/** Each seek rebuilds from snapshot: <= validated work + cells, no growing cache.
 * A poses row replaces the visible actor set. Actions are annotations, not effects.
 */
export function createPlayback(tape) {
  const data = tapes.get(tape); if (!data) fail('unvalidated');
  let frame = 0, blocks, poses, action, actionCount, selected = null;
  const seek = index => {
    if (!integer(index, 0, tape.frames - 1)) fail('frame');
    blocks = new Map(data.initial); poses = new Map(); action = null; actionCount = 0;
    for (let i = 1; i <= index; i++) {
      const r = data.rows[i];
      if (r.type === 'block') blocks.set(key(r.x, r.y, r.z), r.block);
      else if (r.type === 'poses') poses = new Map(r.actors.map(a => [a.actor, { ...a }]));
      else { action = { ...r }; actionCount++; }
    }
    frame = index; return state();
  };
  const state = () => ({ frame, at: data.rows[frame].at, selected,
    blocks: [...blocks].sort(([a], [b]) => a.localeCompare(b)),
    poses: [...poses.values()].map(p => ({ ...p })).sort((a, b) => a.actor.localeCompare(b.actor)),
    selectedPose: selected && poses.has(selected) ? { ...poses.get(selected) } : null,
    action: action && { ...action }, actionCount });
  seek(0);
  return Object.freeze({ seek, reset: () => seek(0), state,
    cellAt(x, y, z) { xyz({ x, y, z }); return blocks.get(key(x, y, z)) ?? null; },
    select(actor) { if (actor !== null && !tape.actors.includes(actor)) fail('selection'); selected = actor; return state(); } });
}
