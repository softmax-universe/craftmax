// Read-only native FSF-3 mission projection. Not ADR-0051 Work or v4 tasks.
import {createFacePresence} from './face-presence.mjs';
const source = /^(surface|coglet|hub):[0-9a-f]{64}$/;
const statuses = new Set(['working', 'needs_help', 'done', 'failed']);
const terminal = new Set(['done', 'failed']);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const shape = (v, required, optional = []) => object(v) && required.every(k => Object.hasOwn(v, k)) &&
  Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const bytes = (v, max) => typeof v === 'string' && Buffer.byteLength(v, 'utf8') <= max;
const id = v => bytes(v, 128) && v.length > 0 && !/[\p{Cc}\p{Cf}]/u.test(v);
const uint = v => Number.isSafeInteger(v) && v >= 0;

// Native Face's application-local prose boundary: never surface raw tool/path
// labels. This is display validation, not an intent classifier or an action gate.
function prose(value, max) {
  if (!bytes(value, 4096) || /[^\P{Cc}\s]/u.test(value)) return null;
  const line = value.replace(/\s+/gu, ' ').trim();
  if (!line || /[_`/\\{}<>\p{Cf}§]/u.test(line) || line.split(' ').some(word => {
    const token = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    return token.includes(':') || /[a-z]\.[a-z]/i.test(token);
  })) return null;
  return [...line].slice(0, max).join('');
}

function validReport(r) {
  return shape(r, ['mission', 'intent', 'status', 'progress'], ['question']) && id(r.mission) &&
    bytes(r.intent, 4096) && statuses.has(r.status) &&
    (r.question == null || bytes(r.question, 4096)) &&
    shape(r.progress, ['done', 'total', 'unit', 'phase']) &&
    uint(r.progress.done) && uint(r.progress.total) && r.progress.done <= r.progress.total &&
    bytes(r.progress.unit, 128) && bytes(r.progress.phase, 128);
}

/** One authenticated native runtime/source lifetime. The embedding stamps source
 * identity, owns grants and calls close on custody loss. No world/task API, chat,
 * retries, callbacks or execution authority is provided by this projection.
 */
export function createFsfIntentProjection({ missionSource, routerSource, now=()=>performance.now() } = {}) {
  if (!source.test(missionSource) || !source.test(routerSource) || missionSource === routerSource) {
    throw Error('Invalid FSF intent configuration');
  }
  const face=createFacePresence({now});
  let closed = false, focus, report, routerSeq = 0, missionSeq = 0;
  const missions = new Set(); // Native Slow bounds lifetime mission IDs at 128.
  function reset() { focus = undefined; report = undefined; face.consume('reset'); }
  function accept(event) {
    if (closed || !object(event) || !uint(event.seq) || event.seq === 0 ||
        !uint(event.logical_time) || !/^[0-9a-f]{32}$/.test(event.correlation_id)) return false;
    const router = event.source === routerSource && event.kind === 'face.focus';
    const mission = event.source === missionSource && event.kind === 'intent.report';
    if (!router && !mission) return false;
    if (event.seq <= (router ? routerSeq : missionSeq)) return false;
    // Consume even invalid/foreign payloads from the pinned stream, like Face;
    // correcting and replaying an already observed sequence is not admission.
    if (router) routerSeq = event.seq; else missionSeq = event.seq;
    const value = event.payload;
    if (router) {
      if (!shape(value, ['mission', 'intent', 'audience'], ['feature_request']) ||
          value.audience !== 'user' || !id(value.mission) ||
          (value.feature_request != null && !id(value.feature_request))) return false;
      const intent = prose(value.intent, 96);
      if (!intent || missions.has(value.mission)) return false;
      if (missions.size >= 128) {
        reset();
        return false;
      }
      // Every switch is a new mission. Never reset terminal/retired IDs, even if
      // a caller tries to change the label or refocus a previously unseen report.
      missions.add(value.mission);
      focus = { mission: value.mission, intent };
      report = undefined;
      face.consume('reset');
      face.consume('objective',{id:value.mission});
    } else {
      if (!validReport(value) || !focus || value.mission !== focus.mission ||
          terminal.has(report?.status)) return false;
      report = { status: value.status, progress: { done: value.progress.done, total: value.progress.total,
        unit: prose(value.progress.unit, 48) ?? 'items', phase: prose(value.progress.phase, 64) ?? 'working' } };
      face.consume('intent.report',{mission:focus.mission,status:report.status,progress:report.progress});
    }
    return true;
  }
  function snapshot() {
    const fast = focus ? 'ready' : 'idle', slow = report?.status ?? 'idle';
    // 'ready' describes routing, not physical execution. IntentReport has no
    // Factory task/run proof: never synthesize a running builder from it.
    face.consume('tick');
    return { presence:face.snapshot(), strip: `Fast: ${fast} | Slow: ${slow} | Factory: idle`, inspectors: [
      { id: 'fast', title: 'Fast', status: fast },
      { id: 'slow', title: 'Slow', status: slow, intent: focus?.intent ?? '',
        progress: report ? { ...report.progress } : null },
      { id: 'factory', title: 'Factory', status: 'idle' },
    ], chat: null };
  }
  function close() { closed = true; reset(); }
  return Object.freeze({ accept, snapshot, close, get focused() { return !!focus; } });
}
