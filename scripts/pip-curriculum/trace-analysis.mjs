// Pure Flightdeck-trace predicates for the advanced interrupt hooks. Entries are
// the /api/trace rows the runner already records: {seq, kind:'action', id, op,
// phase:'dispatch-attempt'|'result', args?, receipt?}. Nothing here touches I/O.
export const MUTATING = /^mc\.(place|fill_area|blueprint|build|break|fill|structure)/;
export const FOLLOW = /^mc\.follow$/;
const array = value => Array.isArray(value) ? value : [];
const isPoint = p => p && typeof p === 'object' && ['x', 'y', 'z'].every(k => Number.isFinite(p[k]));
const isDispatch = e => e?.kind === 'action' && e.phase === 'dispatch-attempt';

export const actions = (entries, since = 0) => array(entries).filter(e => e?.kind === 'action' && e.seq > since);
export const maxSeq = (entries, floor = 0) => array(entries).reduce((n, e) => Math.max(n, e?.seq ?? 0), floor);

// Dispatched ops with no result row yet: the ops that are actually in flight.
export function pendingOps(entries, pattern = MUTATING) {
  const done = new Set(array(entries).filter(e => e.phase === 'result').map(e => e.id));
  return array(entries).filter(e => isDispatch(e) && pattern.test(e.op ?? '') && !done.has(e.id));
}
export const dispatches = (entries, pattern = MUTATING) => array(entries).filter(e => isDispatch(e) && pattern.test(e.op ?? ''));

// A follow goal re-dispatched after the interrupting build request is a zombie.
export const followResurrections = (entries, cutoff) => dispatches(actions(entries, cutoff), FOLLOW);

// Ops from the cancelled build that still move after Stop was confirmed, plus any
// mutation dispatched in the window between halt confirmation and the pivot request.
export function lingeringOps(entries, { cancelledIds, haltSeq, pivotSeq }) {
  const ids = new Set(cancelledIds);
  return actions(entries, haltSeq).filter(e => ids.has(e.id) ||
    (isDispatch(e) && MUTATING.test(e.op ?? '') && e.seq <= pivotSeq));
}

// Evidence that a Stop-style abort happened (not that the model merely replied).
export const ABORT_STATUS = /cancel|abort|stopp|preempt/i;
export function abortSignals(entries, { overview } = {}) {
  const signals = actions(entries).filter(e => /^(mc\.)?(cancel|stop)$/i.test(e.op ?? '') ||
    (e.phase === 'result' && ABORT_STATUS.test(String(e.status ?? e.receipt?.result?.status ?? ''))));
  if (overview?.status?.paused === true) signals.push({ kind: 'status', paused: true });
  return signals;
}

// Every block coordinate a mutating op names (args) or reports (receipt evidence).
export function opPositions(entry) {
  const out = [];
  const walk = (v, depth = 0) => {
    if (depth > 6 || v == null || typeof v !== 'object') return;
    if (isPoint(v)) { out.push({ x: v.x, y: v.y, z: v.z }); return; }
    for (const child of Object.values(v)) walk(child, depth + 1);
  };
  walk(entry?.args); walk(entry?.params?.args);
  for (const change of array(entry?.receipt?.result?.evidence?.changed)) walk(change.pos);
  return out;
}
export function centroid(points) {
  if (!points.length) return null;
  const n = points.length;
  return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n, z: points.reduce((s, p) => s + p.z, 0) / n };
}
export const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Dispatch coordinates are intent, not placement. Only adapter-confirmed changes
// count for redirect/continuation; refused/local receipts cannot pass.
export function changedPositions(e) {
  if (e.phase !== 'result' || e.source !== 'adapter' || (e.status ?? e.receipt?.result?.status) !== 'done') return [];
  return array(e.receipt?.result?.evidence?.changed ?? e.result?.evidence?.changed)
    .filter(c => c.from !== c.to && isPoint(c.pos)).map(c => c.pos);
}
