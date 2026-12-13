// Advisory ordering before guest admission. The guest still validates every step;
// physical dispatch, receipts, cancellation and capability checks are unchanged.
import { approachTarget } from './native-approach.mjs';

const point = p => p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k]));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const axes = ['x', 'y', 'z'];
function build(step) {
  if (!['fill_area', 'place'].includes(step?.skill)) return;
  let args;
  try { args = JSON.parse(step.args_json); } catch { return; }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return;
  const allowed = step.skill === 'place' ? [...axes, 'block'] : [...axes, 'x2', 'y2', 'z2', 'block', 'hollow'];
  if (Object.keys(args).some(k => !allowed.includes(k)) || typeof args.block !== 'string' || !args.block) return;
  if (!axes.every(k => Number.isInteger(args[k]))) return;
  if (step.skill === 'fill_area' && (!axes.every(k => Number.isInteger(args[k + '2'])) || args.y !== args.y2 ||
    (args.hollow !== undefined && typeof args.hollow !== 'boolean'))) return;
  const low = {}, high = {};
  for (const k of axes) {
    low[k] = Math.min(args[k], args[k + '2'] ?? args[k]);
    high[k] = Math.max(args[k], args[k + '2'] ?? args[k]);
  }
  return { step, args, low, high, target: approachTarget('mc.' + step.skill, args) };
}
const overlaps = (a, b) => axes.every(k => a.low[k] <= b.high[k] && b.low[k] <= a.high[k]);
function preposition(step, next) {
  if (step?.skill !== 'goto' || !next) return false;
  let a;
  try { a = JSON.parse(step.args_json); } catch { return false; }
  return a && typeof a === 'object' && !Array.isArray(a) &&
    Object.keys(a).every(k => [...axes, 'r'].includes(k)) && axes.every(k => Number.isInteger(a[k])) &&
    Math.abs(a.x) <= 30000000 && Math.abs(a.z) <= 30000000 && a.y >= -64 && a.y <= 319 &&
    (a.r === undefined || (Number.isInteger(a.r) && a.r >= 1 && a.r <= 8)) &&
    // Only a positioning hop at the following build, not an independent waypoint.
    ['x', 'z'].every(k => a[k] >= next.low[k] && a[k] <= next.high[k]) &&
    a.y >= next.low.y && a.y <= next.high.y + 2;
}

/** Optimize only contiguous disjoint horizontal builds of one material/layer.
 * Queries, explicit waypoints, support-sensitive placement faces, overlapping
 * edits, material changes and layer changes are dependency barriers.
 * Creative-only: actWithApproach does not reposition survival helpers.
 */
export function orderBuildBatch(decision, { position, playProfile } = {}) {
  if (playProfile !== 'creative-sandbox' || decision?.action != null || !Array.isArray(decision?.actions) ||
    decision.actions.length > 32 || !decision.actions.every(step => step && typeof step === 'object' &&
      !Array.isArray(step) && Object.keys(step).every(k => ['skill', 'args_json'].includes(k)) &&
      typeof step.skill === 'string' && typeof step.args_json === 'string')) return decision;
  const steps = decision.actions.filter((step, i, all) => !preposition(step, build(all[i + 1])));
  const ordered = [];
  let cursor = point(position) ? position : undefined;
  for (let i = 0; i < steps.length;) {
    const first = build(steps[i]);
    if (!first) { ordered.push(steps[i++]); cursor = undefined; continue; }
    const run = [first];
    let j = i + 1;
    for (; j < steps.length; j++) {
      const next = build(steps[j]);
      if (!next || next.low.y !== first.low.y || next.args.block !== first.args.block || run.some(a => overlaps(a, next))) break;
      run.push(next);
    }
    // Stable nearest-neighbour sweep: start from observed Pip, then each target
    // centre. Unknown position keeps the first step as the anchor, not (0,0,0).
    while (run.length) {
      let at = 0;
      if (cursor) for (let k = 1; k < run.length; k++)
        if (distance(cursor, run[k].target) < distance(cursor, run[at].target)) at = k;
      const [next] = run.splice(at, 1);
      ordered.push(next.step); cursor = next.target;
    }
    i = j;
  }
  return { ...decision, actions: ordered };
}
