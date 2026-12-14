// Offline reset-proof comparison only: no runner, model, filesystem or world I/O.
// The caller owns collector trust. A source label/hash is not authentication.
import { isDeepStrictEqual as equal } from 'node:util';

export const MAX_TIME_BUDGET_MS = 600_000;
const MAX_BYTES = 262_144, MAX_NODES = 10_000;
const id = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const integer = v => Number.isSafeInteger(v) && v >= 0;
const fields = (v, names) => v && !Array.isArray(v) && typeof v === 'object'
  && equal(Object.keys(v).sort(), names.split(' ').sort());
const binding = v => fields(v, 'eventId actorId policyId runId') && Object.values(v).every(id);

// Reject lossy JSON (including getters) before copying; cap expanded work, not
// just serialized size. This API consumes plain data from trusted host code.
function copyData(input) {
  let nodes = 0, bytes = 0;
  const active = new Set();
  function visit(v, depth) {
    if (++nodes > MAX_NODES || depth > 16) throw Error('input-limit');
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0)) return v;
    if (typeof v === 'string') {
      bytes += Buffer.byteLength(v);
      if (bytes > MAX_BYTES) throw Error('input-limit');
      return v;
    }
    if (!v || typeof v !== 'object' || active.has(v)
      || Object.getPrototypeOf(v) !== (Array.isArray(v) ? Array.prototype : Object.prototype)) throw Error('invalid-json');
    const keys = Reflect.ownKeys(v);
    if (keys.length > MAX_NODES) throw Error('input-limit');
    const descriptors = Object.getOwnPropertyDescriptors(v);
    if (Array.isArray(v) && (v.length > MAX_NODES || keys.length !== v.length + 1
      || Array.from({length:v.length}, (_, i) => String(i)).some(k => !Object.hasOwn(v, k)))) throw Error('invalid-json');
    active.add(v);
    const out = Array.isArray(v) ? [] : {};
    for (const k of keys) {
      if (Array.isArray(v) && k === 'length') continue;
      const d = descriptors[k];
      if (typeof k !== 'string' || !d.enumerable || !Object.hasOwn(d, 'value')) throw Error('invalid-json');
      bytes += Buffer.byteLength(k);
      if (bytes > MAX_BYTES) throw Error('input-limit');
      Object.defineProperty(out, k, {value:visit(d.value, depth + 1), enumerable:true, writable:true, configurable:true});
    }
    active.delete(v);
    return out;
  }
  return visit(input, 0);
}

function armReport(raw, expected, eventId, budget) {
  const errors = [];
  const reject = code => errors.push(code);
  if (!fields(raw, 'binding start status elapsedMs evidence error')) reject('invalid-arm');
  if (!binding(expected) || expected.eventId !== eventId) reject('invalid-expected-binding');
  if (!binding(raw?.binding) || !equal(raw.binding, expected)) reject('arm-binding');
  if (!fields(raw?.start, 'binding sha256') || !binding(raw.start.binding)
    || !equal(raw.start.binding, expected) || !hash(raw.start.sha256)) reject('start-evidence');
  if (!['completed', 'failed', 'skipped'].includes(raw?.status)) reject('arm-status');
  if (!integer(raw?.elapsedMs) || raw.elapsedMs > budget) reject('time-budget');
  if (!(raw?.error === null || typeof raw?.error === 'string' && raw.error.length > 0)) reject('arm-error');
  let outcome = 'unknown';
  const e = raw?.evidence;
  if (e !== null) {
    if (!fields(e, 'source binding outcome observedAtMs') || e.source !== 'trusted-world'
      || !binding(e.binding) || !equal(e.binding, expected)
      || !['pass', 'fail', 'unknown'].includes(e.outcome)
      || !integer(e.observedAtMs) || e.observedAtMs > raw?.elapsedMs || e.observedAtMs > budget) reject('outcome-evidence');
    else outcome = e.outcome;
  }
  if (raw?.status !== 'completed' || raw?.error !== null || errors.length) outcome = 'unknown';
  return {raw, outcome, errors};
}

/**
 * Compare one event, left versus right. Results and digests MUST come from a
 * trusted independent collector, never a policy reply. Unknown is not a tie.
 * `bindings` is the host's expected [left,right] identity, not inferred from arms.
 * Every refusal has comparison:null; bounded JSON arm data survives unchanged.
 */
export function comparePaired(input) {
  let data;
  try { data = copyData(input); }
  catch (error) { return {status:'refused', eventId:null, comparison:null, errors:[error.message], arms:[]}; }
  const {eventId, timeBudgetMs, bindings, arms} = data ?? {};
  const errors = [];
  if (!fields(data, 'eventId timeBudgetMs bindings arms') || !id(eventId)) errors.push('invalid-event');
  if (!integer(timeBudgetMs) || timeBudgetMs < 1 || timeBudgetMs > MAX_TIME_BUDGET_MS) errors.push('invalid-budget');
  if (!Array.isArray(bindings) || bindings.length !== 2 || !bindings.every(binding)
    || bindings[0]?.runId === bindings[1]?.runId) errors.push('invalid-bindings');
  if (!Array.isArray(arms) || arms.length !== 2) errors.push('two-arms-required');
  const reports = Array.isArray(arms) ? arms.map((a, i) => armReport(a, bindings?.[i], eventId, timeBudgetMs)) : [];
  if (reports.some(a => a.errors.length)) errors.push('invalid-arm-evidence');
  if (reports.length === 2 && reports[0].raw?.start?.sha256 !== reports[1].raw?.start?.sha256) errors.push('starting-world-mismatch');
  if (reports.some(a => a.outcome === 'unknown')) errors.push('unknown-outcome');
  if (errors.length) return {status:'refused', eventId:id(eventId) ? eventId : null, comparison:null, errors, arms:reports};
  const [left, right] = reports.map(a => a.outcome);
  const result = left === right ? 'tie' : left === 'pass' ? 'win' : 'loss';
  return {status:'compared', eventId, comparison:{left:result, right:result === 'tie' ? 'tie' : result === 'win' ? 'loss' : 'win'}, errors, arms:reports};
}
