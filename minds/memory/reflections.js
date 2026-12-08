// Bounded typed hints, never world prose, model output, or controller authority.
import {privacyTags, canRead} from './privacy.js';
export const REFLECTION_LIMIT = 16;
export const REFLECTION_BYTES = 4096;
const constraints = Object.freeze({
  no_path: 'route_requires_clearance',
  out_of_reach: 'target_requires_visible_reach',
  no_support: 'placement_requires_support',
});
const xyz = p => p && ['x', 'y', 'z'].every(k => Number.isSafeInteger(p[k]))
  && Math.abs(p.x) <= 30000000 && Math.abs(p.z) <= 30000000 && p.y >= -2048 && p.y <= 2047;
const same = (a, b) => a.code === b.code && JSON.stringify(privacyTags(a)) === JSON.stringify(privacyTags(b))
  && ['x', 'y', 'z'].every(k => a.pos[k] === b.pos[k]);

// Positive projection also sanitizes older/host-provided snapshots at save/load.
export function projectReflections(rows = []) {
  if (!Array.isArray(rows)) throw new TypeError('Invalid failure reflections');
  const out = [];
  for (const row of rows.slice(-REFLECTION_LIMIT)) {
    if (!xyz(row?.pos) || !Object.hasOwn(constraints, row?.code)
      || !Number.isSafeInteger(row.occurrences) || row.occurrences < 1) continue;
    const pos = { x: row.pos.x, y: row.pos.y, z: row.pos.z };
    out.push({ pos, code: row.code, constraint: constraints[row.code], occurrences: Math.min(255, row.occurrences), ...privacyTags(row) });
  }
  while (Buffer.byteLength(JSON.stringify(out) + '\n') > REFLECTION_BYTES) out.shift();
  return out;
}

export function reflectFailure(rows, event, action, metadata) {
  const out = projectReflections(rows);
  if (!action || event.correlation_id !== action.correlation_id
    || !['mc.goto', 'mc.dig', 'mc.place'].includes(action.kind) || !xyz(action.payload)) return out;
  const code = event.kind === 'mc.stuck' ? 'no_path'
    : event.kind === 'mc.result' && ['failed', 'rejected'].includes(event.payload?.status) ? event.payload.code : null;
  if (!Object.hasOwn(constraints, code)) return out;
  if (code === 'no_support' && action.kind !== 'mc.place') return out;
  if (code === 'no_path' && action.kind !== 'mc.goto') return out;
  const pos = { x: action.payload.x, y: action.payload.y, z: action.payload.z };
  const row = { pos, code, constraint: constraints[code], occurrences: 1, ...privacyTags(metadata) };
  const previous = out.find(r => same(r, row));
  if (previous) row.occurrences = Math.min(255, previous.occurrences + 1);
  return projectReflections([...out.filter(r => !same(r, row)), row]);
}

// Count-one entries are only bounded counters. Repeated failures become lessons;
// hosts may explicitly project these for planning, never as authorization/bans.
export function failureLessons(snapshot, reader) {
  return projectReflections(snapshot.reflections).filter(row => row.occurrences >= 2 && canRead(row,reader))
    .map(({pos,code,constraint,occurrences}) => ({pos,code,constraint,occurrences}));
}
