// Offline receipt accounting only: never dispatches actions or infers world effects.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readTape } from './mind.mjs';
import { validateResult } from '../../driver/src/schema.mjs';

const codes = JSON.parse(readFileSync(new URL('../../spec/v0.1/codes.json', import.meta.url)));
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const id = x => typeof x === 'string' && x.length > 0;
const key = x => id(x?.body) && id(x?.correlation_id) ? JSON.stringify([x.body, x.correlation_id]) : null;
const blockedCodes = new Set(['blocked', 'occupied', 'no_support', 'unbreakable', 'protected',
  'not_in_claim', 'out_of_reach', 'no_path', 'stuck']);
const changedOps = new Set(['mc.dig', 'mc.place', 'mc.clear_area', 'mc.fill_area', 'mc.blueprint', 'mc.collect']);

function outcome(action, receipt) {
  const r = receipt?.payload;
  if (!validateResult(action.kind, r).ok || !codes.status[r.status]?.includes(r.code)) return 'unknown';
  if (r.status === 'done') {
    if (changedOps.has(action.kind) && Array.isArray(r.evidence.changed) && r.evidence.changed.length === 0) return 'noop';
    if (action.kind === 'mc.interact' && r.evidence.changed === 0) return 'noop';
    return 'done'; // Not proof of progress; no-op is never inferred from absent evidence.
  }
  if (r.status === 'rejected' && r.code === 'already_satisfied') return 'noop';
  return blockedCodes.has(r.code) ? 'blocked' : 'failed';
}

/** Original mind action/event envelopes, scoped to one recording/run.
 * Exact (body, correlation_id) joins only; identical duplicates count once,
 * conflicting duplicates poison that action's outcome. No positional joins.
 */
export function auditActions({ actions, results }) {
  if (!Array.isArray(actions) || !Array.isArray(results)) throw Error('audit arrays required');
  const originals = new Map(), receipts = new Map();
  let duplicateActions = 0, duplicateResults = 0, malformedResults = 0, anonymous = 0;
  for (const action of actions) {
    if (!object(action) || typeof action.kind !== 'string' || !action.kind.startsWith('mc.') || action.kind === 'mc.result') continue;
    const k = key(action) ?? `anonymous:${anonymous++}`;
    if (originals.has(k)) {
      duplicateActions++;
      const prior = originals.get(k);
      if (!isDeepStrictEqual(prior.action, action)) prior.conflict = true;
    } else originals.set(k, { action, conflict: false });
  }
  for (const receipt of results) {
    if (receipt?.kind !== 'mc.result' || !key(receipt)) { malformedResults++; continue; }
    const k = key(receipt);
    if (receipts.has(k)) {
      duplicateResults++;
      const prior = receipts.get(k);
      if (!isDeepStrictEqual(prior.receipt, receipt)) prior.conflict = true;
    } else receipts.set(k, { receipt, conflict: false });
  }
  const counts = { blocked: 0, failed: 0, noop: 0, unknown: 0, done: 0 };
  const cells = new Set();
  let matched = 0, missingReceipts = 0, actionsWithTargetCell = 0;
  for (const [k, { action, conflict }] of originals) {
    const received = receipts.get(k);
    if (received) matched++; else missingReceipts++;
    const category = !key(action) || conflict || received?.conflict || !received
      ? 'unknown' : outcome(action, received.receipt);
    counts[category]++;
    // Direct XYZ targets only. Regions, entities and paths are not expanded or guessed.
    const p = action.payload;
    if (id(action.body) && object(p) && ['x', 'y', 'z'].every(c => Number.isFinite(p[c]))) {
      actionsWithTargetCell++;
      cells.add(JSON.stringify([action.body, ...['x', 'y', 'z'].map(c => Math.floor(p[c]))]));
    }
  }
  const total = originals.size, known = total - counts.unknown;
  return {
    scope: 'offline-original-mc-actions', counts,
    denominators: { actions: total, matchedReceipts: matched, knownOutcomes: known },
    blockedFraction: total ? counts.blocked / total : null,
    stuck: total ? counts.blocked / total > 0.5 : false,
    distinctTargetedCells: cells.size, actionsWithTargetCell,
    diagnostics: { duplicateActions, duplicateResults, malformedResults, missingReceipts,
      unmatchedResults: [...receipts.keys()].filter(k => !originals.has(k)).length },
  };
}

export function auditMindTape(tape) {
  if (!Array.isArray(tape?.steps)) throw Error('mind tape required');
  // Product bindings may wrap receipts; never silently treat those as missing.
  if (!['helper-core', 'helper-menu', 'helper-guard'].includes(tape.header?.mind)) throw Error('unsupported audit binding');
  return auditActions({ actions: tape.steps.flatMap(s => s.actions),
    results: tape.steps.filter(s => s.event?.kind === 'mc.result').map(s => s.event) });
}

export function main(args = process.argv.slice(2)) {
  try {
    if (args.length !== 1) throw Error('one private mind tape required');
    console.log(JSON.stringify(auditMindTape(readTape(args[0]))));
    return 0; // A stuck flag is data, not an execution/CI failure.
  } catch {
    console.error('Action audit requires one complete private mind tape.');
    return 2; // Never echo private paths, IDs, coordinates or parser errors.
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
