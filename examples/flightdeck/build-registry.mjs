// memory/world build registry: the native runtime's own record of what the helper built, where, and
// from what. Fed by completed mc.fill_area / mc.place / mc.clear_area / mc.blueprint receipts so the
// Slow Loop can name its own structures without flying around to rediscover them.
// Advisory recall only: remembered bounds are never fresh observation or permission to modify.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
// Product code must not import the fixture-only Command Deck outcome helper, so this keeps the same
// authority rule locally: only an adapter/controller receipt that says done counts as completed.
function actionOutcome(receipt) {
  let value = receipt;
  for (let depth = 0; depth < 8 && value && typeof value === 'object'; depth++) {
    if (value.error) return { status: 'failed' };
    if (value.source === 'controller') {
      const progress = {};
      for (const key of ['placed', 'removed']) if (Number.isSafeInteger(value[key]) && value[key] >= 0) progress[key] = value[key];
      return { status: value.status === 'done' && value.done === true && !value.stop_unconfirmed ? 'done' : 'unknown', progress };
    }
    if (value.source) {
      const status = value.result && typeof value.result === 'object' ? value.result.status : undefined;
      return { status: status === 'done' && value.source === 'adapter' ? 'done' : 'unknown' };
    }
    if (value.result && typeof value.result === 'object') { value = value.result; continue; }
    if (value.value && typeof value.value === 'object') { value = value.value; continue; }
    return { status: 'unknown' };
  }
  return { status: 'unknown' };
}

export const WORLD_COGLET = 'memory/world';
export const REGISTRY_LIMIT = 24;
export const RECALL_LIMIT = 12;
export const UPDATE_LOG_LIMIT = 100;
export const WORLD_INSTRUCTION = 'Structures I built or changed, remembered by the native world memory (oldest first). ' +
  'Use them to answer where my houses/builds are and to plan combining or extending them without re-exploring. ' +
  'Bounds are inclusive block coordinates and may be stale; confirm with a fresh query before destructive work.';

const AXES = ['x', 'y', 'z'];
const BUILD_OPS = new Set(['mc.fill_area', 'mc.place', 'mc.clear_area', 'mc.blueprint']);
const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
const MERGE_GAP = 1;
const num = v => Number.isFinite(v);
const point = p => !!p && AXES.every(k => num(p[k]));
const floorPoint = p => Object.fromEntries(AXES.map(k => [k, Math.floor(p[k])]));
const boundsOf = points => ({ min: Object.fromEntries(AXES.map(k => [k, Math.min(...points.map(p => p[k]))])),
  max: Object.fromEntries(AXES.map(k => [k, Math.max(...points.map(p => p[k]))])) });
const centerOf = b => Object.fromEntries(AXES.map(k => [k, (b.min[k] + b.max[k] + 1) / 2]));
const union = (a, b) => boundsOf([a.min, a.max, b.min, b.max]);
const overlaps = (a, b, gap = 0) => AXES.every(k => a.min[k] - gap <= b.max[k] && b.min[k] - gap <= a.max[k]);
const covers = (outer, inner) => AXES.every(k => outer.min[k] <= inner.min[k] && outer.max[k] >= inner.max[k]);
const strip = block => String(block ?? '').replace(/^minecraft:/, '').replaceAll('_', ' ');
const clip = (text, max = 120) => String(text ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max);
const coords = p => `${p.x},${p.y},${p.z}`;
const span = b => `${coords(b.min)} → ${coords(b.max)}`;
const dims = b => AXES.map(k => b.max[k] - b.min[k] + 1).join('x');

/** Region an op targeted, or null when the args do not describe one. */
function argsBox(op, a) {
  if (!a || typeof a !== 'object') return null;
  if (op === 'mc.place') return point(a) ? { min: floorPoint(a), max: floorPoint(a) } : null;
  if (op === 'mc.blueprint') {
    if (!point(a) || !point(a.size)) return null;
    const min = floorPoint(a);
    return { min, max: Object.fromEntries(AXES.map(k => [k, min[k] + Math.max(1, Math.floor(a.size[k])) - 1])) };
  }
  if (!point(a) || !['x2', 'y2', 'z2'].every(k => num(a[k]))) return null;
  return boundsOf([floorPoint(a), floorPoint({ x: a.x2, y: a.y2, z: a.z2 })]);
}

function changedCells(receipt) {
  const rows = receipt?.source === 'adapter' ? receipt.result?.evidence?.changed : undefined;
  return Array.isArray(rows) ? rows.filter(r => point(r?.pos)).slice(0, 96) : [];
}

export class BuildRegistry {
  constructor({ file, now = () => Date.now(), limit = REGISTRY_LIMIT, onUpdate } = {}) {
    Object.assign(this, { file, now, limit, onUpdate });
    this.landmarks = []; this.builds = []; this.seq = 0; this.log = [];
    if (file) {
      try {
        const saved = JSON.parse(readFileSync(file, 'utf8'));
        if (saved?.version === 1 && Array.isArray(saved.builds))
          this.builds = saved.builds.filter(b => b && typeof b.id === 'string' && point(b.bbox?.min) && point(b.bbox?.max)).slice(-limit);
        if (Array.isArray(saved?.landmarks)) this.landmarks = saved.landmarks;
        if (Array.isArray(saved?.log)) this.log = saved.log.slice(-UPDATE_LOG_LIMIT);
        this.seq = Number.isSafeInteger(saved?.seq) ? saved.seq : this.builds.length;
      } catch { /* missing or corrupt advisory memory starts empty */ }
    }
  }
  rememberObservations(rows) {
    const known = new Set(this.landmarks.map(l => l.id));
    for (const row of rows) {
      const positions = [];
      const visit = (value, key, depth = 0) => {
        if (!value || typeof value !== 'object' || depth > 4) return;
        if (point(value)) { positions.push([key, value]); return; }
        for (const [name, child] of Object.entries(value)) visit(child, key ? key + '.' + name : name, depth + 1);
      };
      visit(row.data, '');
      for (const [kind, position] of positions) {
        if (!point(position)) continue;
        const id = `observed:${kind}:${coords(position)}`;
        if (known.has(id)) continue;
        known.add(id);
        this.landmarks.push({ id, name: `Observed ${kind}`, kind: 'observation', center: { ...position },
          fact: row.text, built_at: row.at });
      }
    }
    this.save();
  }
  save() {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      writeFileSync(temporary, JSON.stringify({ version: 1, seq: this.seq, builds: this.builds, landmarks: this.landmarks, log: this.log }), { mode: 0o600 });
      renameSync(temporary, this.file);
    } catch { /* advisory persistence must not break the product */ }
  }
  update(action, summary, build) {
    const at = this.now();
    const entry = { timestamp: new Date(at).toISOString(), at, coglet: WORLD_COGLET, action, summary: clip(summary, 200),
      ...(build ? { build_id: build.id } : {}) };
    this.log = [...this.log, entry].slice(-UPDATE_LOG_LIMIT);
    this.save();
    try { this.onUpdate?.(entry); } catch { /* observers are best effort */ }
    return entry;
  }
  /** Record one finished primitive. `turn` groups ops of the same owner request into one structure. */
  observe({ op, args, receipt, body, turn } = {}) {
    if (!BUILD_OPS.has(op)) return undefined;
    const outcome = actionOutcome(receipt);
    const cells = changedCells(receipt);
    const placed = Number.isSafeInteger(outcome.progress?.placed) ? outcome.progress.placed : 0;
    const removed = Number.isSafeInteger(outcome.progress?.removed) ? outcome.progress.removed : 0;
    const skipped = Array.isArray(receipt?.result?.evidence?.skipped) && receipt.result.evidence.skipped.length > 0;
    const done = outcome.status === 'done' && !skipped;
    if (!done && !cells.length && !placed && !removed) return undefined; // no confirmed effects
    const planned = argsBox(op, args);
    if (op === 'mc.clear_area') return this.cleared({ args, planned, cells, body, done });
    const real = cells.filter(c => !AIR.has(c.to)).map(c => c.pos);
    if (!done && !real.length && !placed) return undefined;
    // A finished op owns its whole target box; a partial one only what it demonstrably changed.
    const bbox = done && planned ? planned : real.length ? boundsOf(real) : planned;
    if (!bbox) return undefined;
    const materials = [...new Set([...cells.map(c => c.to).filter(b => b && !AIR.has(b)), ...(typeof args?.block === 'string' ? [args.block] : [])])].sort();
    const note = op === 'mc.blueprint' ? `${args.shape ?? 'blueprint'} ${dims(bbox)}`
      : op === 'mc.fill_area' ? `${args.hollow ? 'hollow ' : ''}fill ${dims(bbox)}` : 'block placed';
    return this.built({ op, bbox, materials, note, body, turn, complete: done, shape: args?.shape, hollow: args?.hollow });
  }
  built({ op, bbox, materials, note, body, turn, complete, shape, hollow }) {
    const at = this.now();
    // Same request touching an existing structure extends it; a later overlapping build modifies it.
    const target = this.builds.find(b => (turn !== undefined && b.turn === turn && overlaps(b.bbox, bbox, MERGE_GAP)) || overlaps(b.bbox, bbox));
    if (target) {
      const before = span(target.bbox);
      target.bbox = union(target.bbox, bbox); target.center = centerOf(target.bbox); target.floor_y = target.bbox.min.y;
      target.materials = [...new Set([...target.materials, ...materials])].sort();
      target.notes = [...target.notes, note].slice(-6);
      target.complete = target.complete && complete; target.updated_at = at; target.ops = (target.ops ?? 1) + 1;
      if (turn !== undefined) target.turn = turn;
      this.save();
      return this.update('modified', `${target.name} ${before} → ${span(target.bbox)} (${note})`, target);
    }
    const kind = shape ?? (op === 'mc.place' ? 'block' : hollow ? 'shell' : 'structure');
    const name = `${strip(materials[0] ?? 'blocks')} ${kind === 'hut' ? 'house' : kind} #${++this.seq}`;
    const build = { id: `build:${this.seq}`, name, kind: 'structure', bbox, center: centerOf(bbox), floor_y: bbox.min.y,
      materials, doorway: null, notes: [note], built_at: at, updated_at: at, complete, ops: 1, by: body, turn };
    this.builds = [...this.builds, build].slice(-this.limit);
    return this.update('recorded', `${name} at ${span(bbox)}, center ${coords(build.center)}, floor y ${build.floor_y}, ${materials.map(strip).join('/') || 'unknown materials'}`, build);
  }
  cleared({ args, planned, cells, body, done }) {
    const at = this.now();
    const removedCells = cells.filter(c => AIR.has(c.to)).map(c => c.pos);
    const region = done ? planned : removedCells.length ? boundsOf(removedCells) : null;
    if (!region) return undefined;
    const floor = num(args?.floor_y) ? Math.floor(args.floor_y) : -Infinity;
    const box = { min: { ...region.min, y: Math.max(region.min.y, floor + 1) }, max: region.max };
    if (box.min.y > box.max.y) return undefined;
    const hits = this.builds.filter(b => done ? overlaps(b.bbox, box)
      : removedCells.some(p => p.y > floor && covers(b.bbox, { min: p, max: p })));
    if (!hits.length) return this.update('cleared', `Cleared ${removedCells.length || 'area'} blocks at ${span(box)}; no remembered build there`);
    let entry;
    for (const b of hits) {
      const scope = { min: { ...b.bbox.min, y: Math.max(b.bbox.min.y, floor + 1) }, max: b.bbox.max };
      const everything = done && scope.min.y <= scope.max.y && covers(box, scope);
      if (everything) {
        this.builds = this.builds.filter(x => x !== b);
        entry = this.update('removed', `${b.name} at ${span(b.bbox)} cleared away`, b);
        continue;
      }
      // A narrow opening through a wall of the structure is its doorway.
      const width = AXES.map(k => box.max[k] - box.min[k] + 1);
      const doorway = done && width.filter(w => w > 1).length <= 2 && Math.min(width[0], width[2]) === 1 && width[1] >= 2 && width[1] <= 3;
      if (doorway) b.doorway = { center: { x: (box.min.x + box.max.x + 1) / 2, y: box.min.y, z: (box.min.z + box.max.z + 1) / 2 }, width: Math.max(width[0], width[2]), height: width[1] };
      b.notes = [...b.notes, doorway ? `doorway at ${coords(box.min)}` : `cleared ${span(box)}`].slice(-6);
      b.updated_at = at; b.complete = false;
      this.save();
      entry = this.update('modified', `${b.name}: ${doorway ? 'doorway cut' : 'part cleared'} at ${span(box)}`, b);
    }
    return entry;
  }
  /** Compact structures list shared by the Slow prompt and Flightdeck. */
  summary(limit = RECALL_LIMIT) {
    const time = this.now();
    return this.builds.slice(-limit).map(b => ({ name: b.name, bounds: { min: b.bbox.min, max: b.bbox.max }, center: b.center,
      floor_y: b.floor_y, materials: b.materials.slice(0, 4), ...(b.doorway ? { doorway: b.doorway } : {}),
      complete: b.complete, ago_s: Math.max(0, Math.round((time - b.built_at) / 1000)) }));
  }
  /** Slow Loop recall payload (prompt L4). Empty when nothing is remembered. */
  recall(limit = RECALL_LIMIT) {
    const builds = this.summary(limit);
    const landmarks = this.landmarks.slice(-limit).map(row => structuredClone(row));
    return builds.length || landmarks.length ? { memory: WORLD_COGLET, instruction: WORLD_INSTRUCTION, builds, landmarks } : null;
  }
  /** Flightdeck projection shaped like the legacy World-Memory entries. */
  projection() {
    const rows = this.builds.map(b => ({ id: b.id, name: b.name, kind: b.kind, bbox: b.bbox, center: b.center, floor_y: b.floor_y,
      materials: b.materials, doorway: b.doorway ?? undefined, fact: b.notes.at(-1), built_at: b.built_at, complete: b.complete }));
    return { landmarks: [...this.landmarks, ...rows], builds: rows.slice(-10), updates: this.log.slice(-UPDATE_LOG_LIMIT) };
  }
}
