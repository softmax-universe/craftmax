// Bounded offline single-block accounting; no planner, replay or world access.
import { isDeepStrictEqual as equal } from 'node:util';
import { auditActions } from './action-audit.mjs';

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const id = x => typeof x === 'string' && x.length > 0;
const key = x => id(x?.body) && id(x?.correlation_id)
  ? JSON.stringify([x.body, x.correlation_id]) : null;
const xyz = ['x', 'y', 'z'];
const pos = x => object(x) && xyz.every(c => Number.isFinite(x[c]));
const cell = x => pos(x) && xyz.every(c => Number.isInteger(x[c]));
const samePos = (a, b) => pos(a) && pos(b) && xyz.every(c => a[c] === b[c]);
const distance = (a, b) => Math.hypot(...xyz.map(c => a[c] - b[c]));
const counts = x => object(x) && ['source', 'carried', 'destination'].every(c => x[c] === 0 || x[c] === 1)
  && x.source + x.carried + x.destination === 1;
const stage = x => x.source ? 0 : x.carried ? 1 : 2;

function group(rows) {
  const map = new Map();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    const prior = map.get(k);
    if (!prior) map.set(k, { row, conflict: false });
    else if (!equal(prior.row, row)) prior.conflict = true;
  }
  return map;
}

function classify(goal, action, receipt, observation) {
  const { before, after } = observation;
  if (!counts(before) || !counts(after)) return 'cannot-tell';
  const p = action.payload, r = receipt.payload;
  // Receipt validity/success is necessary, never sufficient, for attribution.
  if (!['mc.goto', 'mc.dig', 'mc.place'].includes(action.kind)
      || auditActions({ actions: [action], results: [receipt] }).counts.done !== 1
      || !cell(p)) return 'cannot-tell';
  const b = stage(before), a = stage(after);
  if (action.kind === 'mc.goto') {
    if (a !== b || !pos(before.position) || !pos(after.position)
        || !samePos(r.evidence.pos, after.position)) return 'cannot-tell';
    if (b === 2) return 'does-not-serve';
    const target = b === 0 ? goal.from : goal.to;
    return distance(after.position, target) < distance(before.position, target)
      ? 'serves' : 'does-not-serve';
  }
  const digging = action.kind === 'mc.dig';
  const material = digging ? p.expectedBlock : p.block;
  const changed = r.evidence.changed;
  // Require exactly the claimed single-cell transition, even for unrelated acts.
  if (!id(material) || !Array.isArray(changed) || changed.length !== 1
      || !samePos(changed[0].pos, p)
      || changed[0].from !== (digging ? material : 'minecraft:air')
      || changed[0].to !== (digging ? 'minecraft:air' : material)) return 'cannot-tell';
  const target = digging ? goal.from : goal.to;
  if (material !== goal.block || !samePos(p, target)) return a === b ? 'does-not-serve' : 'cannot-tell';
  const held = r.evidence.held;
  if (digging ? held?.item !== goal.block || held?.count !== 1 : held !== null) return 'cannot-tell';
  return b === (digging ? 0 : 1) && a === b + 1 ? 'serves' : 'cannot-tell';
}

/** One run, one explicit move-block goal, original normalized mc envelopes.
 * observations: [{body, correlation_id, before, after}], each snapshot contains
 * source/carried/destination goal-block counts (0|1, sum=1), and optional position.
 * These supplied observations are assertions, not authenticated world evidence.
 * Exact duplicate rows collapse; conflicting rows poison their join. No IDs or
 * private positions/text are emitted. Unsupported or incomplete evidence stays unknown.
 */
export function auditMoveBlockGoal({ goal, actions, results, observations }) {
  if (!object(goal) || goal.kind !== 'move-block' || !id(goal.body)
      || (goal.count !== undefined && goal.count !== 1)
      || !cell(goal.from) || !cell(goal.to) || samePos(goal.from, goal.to)
      || !/^minecraft:[a-z0-9_]+$/.test(goal.block) || goal.block === 'minecraft:air') {
    throw Error('explicit single-block move goal required');
  }
  if (![actions, results, observations].every(Array.isArray)) throw Error('audit arrays required');
  const originals = actions.filter(x => object(x) && typeof x.kind === 'string'
    && x.kind.startsWith('mc.') && x.kind !== 'mc.result');
  const indexed = group(originals), receipts = group(results.filter(x => x?.kind === 'mc.result'));
  const progress = group(observations);
  const verdicts = { serves: 0, 'does-not-serve': 0, 'cannot-tell': originals.filter(x => !key(x)).length };
  const assessed = [];
  for (const [k, entry] of indexed) {
    const receipt = receipts.get(k), observation = progress.get(k);
    const verdict = entry.row.body !== goal.body || entry.conflict || !receipt || receipt.conflict
      || !observation || observation.conflict ? 'cannot-tell'
      : classify(goal, entry.row, receipt.row, observation.row);
    assessed.push({ kind: entry.row.kind, verdict });
  }
  // One transfer can consume each source→hand / hand→destination edge once.
  // Distinct IDs claiming the same edge cannot be disambiguated by row order.
  for (const kind of ['mc.dig', 'mc.place']) {
    const claims = assessed.filter(x => x.kind === kind && x.verdict === 'serves');
    if (claims.length > 1) for (const claim of claims) claim.verdict = 'cannot-tell';
  }
  for (const { verdict } of assessed) verdicts[verdict]++;
  return { scope: 'offline-single-move-block-goal', counts: verdicts,
    denominators: { actions: Object.values(verdicts).reduce((a, b) => a + b, 0),
      knownVerdicts: verdicts.serves + verdicts['does-not-serve'] } };
}
