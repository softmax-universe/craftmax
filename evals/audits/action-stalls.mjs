// Offline receipt diagnostic only: no action authority or physical progress claim.
import { createHash } from 'node:crypto';
import { validateSession } from '../../connector/wire-log.mjs';
import { validProjectedResult } from '../../ops/report/projected-result.mjs';

export const MAX_ROWS = 100_000;
export const INVALID_INPUT = 'Invalid action-stall evidence.';
const OPS = ['mc.dig', 'mc.place', 'mc.take', 'mc.store'];
const OUTCOMES = ['done', 'rejected', 'failed', 'missing', 'ambiguous', 'invalid',
  'redacted', 'error', 'cancelled', 'timed_out', 'before_dispatch', 'duplicate_dispatch'];
const endpointKey = r => JSON.stringify([r.session, r.server, r.generation, r.payload.message.id]);
const scopeKey = r => JSON.stringify([r.session, r.server, r.generation, r.body]);
const dispatchKey = r => JSON.stringify([r.session, r.server, r.generation, r.body, r.payload.message.id]);
const digest = s => createHash('sha256').update(s).digest('hex');
const counts = () => Object.fromEntries(OUTCOMES.map(k => [k, 0]));
const target = r => {
  const args = r.payload.message.params?.args;
  return !r.payload.credential_redacted && ['x', 'y', 'z'].every(k => Number.isSafeInteger(args?.[k])) &&
    Math.abs(args.x) <= 30_000_000 && Math.abs(args.z) <= 30_000_000 && args.y >= -2048 && args.y <= 2047
    ? JSON.stringify([args.x, args.y, args.z]) : null;
};
function group() {
  return { outcomes: counts(), operations: new Map(), targets: new Map(), unknown: 0 };
}
function metrics(outcomes) {
  const dispatched = Object.values(outcomes).reduce((a, b) => a + b, 0);
  const bad = outcomes.rejected + outcomes.failed;
  return { dispatched, outcomes, observedBadFraction: dispatched ? bad / dispatched : null,
    threshold: 0.5, flagged: dispatched > 0 && bad * 2 > dispatched,
    complete: outcomes.done + bad === dispatched };
}
function coordinates(g) {
  const known = [...g.targets.values()].reduce((a, b) => a + b, 0);
  return { known, unknown: g.unknown, distinct: g.targets.size,
    repeated: known - g.targets.size, maxDispatchesPerTarget: [...g.targets.values()].reduce((a, b) => Math.max(a, b), 0) };
}
function add(g, op, outcome, coordinate) {
  g.outcomes[outcome]++;
  const perOp = g.operations.get(op) ?? counts();
  perOp[outcome]++; g.operations.set(op, perOp);
  if (coordinate === null) g.unknown++;
  else g.targets.set(coordinate, (g.targets.get(coordinate) ?? 0) + 1);
}

/**
 * Follows ReportSnapshot's complete issuance index, root-receipt and projected
 * result contracts. Unlike the interactive snapshot, this diagnostic retains
 * contradictory issuance/receipt states as uncertainty rather than throwing.
 * Body is part of dispatch identity here; a null-body root must resolve uniquely
 * across ALL issued operations, not only the four counted mutations.
 */
export function auditActionStalls(rows) {
  try { return summarize(rows); }
  catch { throw Error(INVALID_INPUT); } // Never expose source values/schema errors.
}
function summarize(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw Error();
  validateSession(rows);
  const times = new Map(), dispatches = new Map(), issued = new Map();
  for (const row of rows) {
    if (row.at < (times.get(row.session) ?? 0)) throw Error();
    times.set(row.session, row.at);
    if (row.kind !== 'wire' || row.direction !== 'to_adapter') continue;
    const k = dispatchKey(row);
    let action = dispatches.get(k);
    if (action) { action.requests.push(row); continue; }
    const candidates = issued.get(endpointKey(row)) ?? { byBody: new Map(), ambiguousRoot: false };
    action = { request: row, requests: [row], receipts: [], candidates };
    dispatches.set(k, action);
    candidates.byBody.set(row.body, action); issued.set(endpointKey(row), candidates);
  }
  for (const row of rows) {
    if (row.kind !== 'wire' || row.direction !== 'to_runtime') continue;
    const message = row.payload.message;
    if (!Object.hasOwn(message, 'id') ||
        !(Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))) continue;
    const candidates = issued.get(endpointKey(row));
    if (!candidates) continue;
    if (row.body === null && candidates.byBody.size > 1) candidates.ambiguousRoot = true;
    else {
      const action = row.body === null ? candidates.byBody.values().next().value : candidates.byBody.get(row.body);
      if (action) action.receipts.push(row);
    }
  }
  const scopes = new Map();
  for (const action of dispatches.values()) {
    const { request, requests, receipts } = action;
    const op = request.payload.message.method;
    // A conflicting op on a repeated scoped ID cannot remove the mutation.
    const mutationOps = OPS.filter(o => requests.some(r => r.payload.message.method === o));
    if (!mutationOps.length) continue;
    const countedOp = mutationOps.includes(op) ? op : mutationOps[0];
    let outcome;
    if (requests.length !== 1) outcome = 'duplicate_dispatch';
    else if (receipts.some(r => r.seq <= request.seq)) outcome = 'before_dispatch';
    else if (action.candidates.ambiguousRoot || receipts.length > 1) outcome = 'ambiguous';
    else if (!receipts.length) outcome = 'missing';
    else {
      const receipt = receipts[0], message = receipt.payload.message;
      outcome = request.payload.credential_redacted || receipt.payload.credential_redacted ? 'redacted'
        : Object.hasOwn(message, 'error') ? 'error'
        : validProjectedResult(countedOp, message.result) ? message.result.status : 'invalid';
    }
    const key = scopeKey(request), g = scopes.get(key) ?? group();
    // Conflicting dispatch coordinates are not observable as one target.
    const coordinate = requests.length === 1 ? target(request) : null;
    add(g, countedOp, outcome, coordinate); scopes.set(key, g);
  }
  const total = counts(), operations = new Map();
  const coordinateTotals = { known: 0, unknown: 0, distinct: 0, repeated: 0, maxDispatchesPerTarget: 0 };
  const groups = [...scopes].map(([key, g]) => {
    for (const k of OUTCOMES) total[k] += g.outcomes[k];
    for (const [op, c] of g.operations) {
      const dest = operations.get(op) ?? counts();
      for (const k of OUTCOMES) dest[k] += c[k];
      operations.set(op, dest);
    }
    const coords = coordinates(g);
    for (const k of ['known', 'unknown', 'distinct', 'repeated']) coordinateTotals[k] += coords[k];
    coordinateTotals.maxDispatchesPerTarget = Math.max(coordinateTotals.maxDispatchesPerTarget, coords.maxDispatchesPerTarget);
    return { scopeDigest: digest(key), ...metrics(g.outcomes), coordinateTargets: coords,
      operations: OPS.filter(op => g.operations.has(op)).map(op => ({ op, ...metrics(g.operations.get(op)) })) };
  }).sort((a, b) => a.scopeDigest < b.scopeDigest ? -1 : a.scopeDigest > b.scopeDigest ? 1 : 0);
  return { version: 1, ...metrics(total), coordinateTargets: coordinateTotals,
    noOpCount: null, noOpReason: 'not_observable_from_wire_receipts',
    coverage: 'supplied_evidence_only', targetIdentity: 'scoped_coordinate_targets_not_world_cells',
    operations: OPS.filter(op => operations.has(op)).map(op => ({ op, ...metrics(operations.get(op)) })), scopes: groups };
}
