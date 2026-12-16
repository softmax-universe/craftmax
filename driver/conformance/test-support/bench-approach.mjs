// Fast-loop recovery: in creative-sandbox a build action that Paper refused as
// out_of_reach is retried exactly once after moving the helper within reach,
// instead of burning a Slow planner round. Never loops and never widens scope.
const BUILD_OPS = new Set(['mc.place', 'mc.fill_area', 'mc.clear_area']);
// Goto arrival measures feet, while place also checks eye-to-cell visibility.
// Radius 2 can stop behind the preceding bench row; use a closer stance,
// but keep a placing helper above the cell it is about to fill.
const APPROACH_RADIUS = 1;


function isZeroChangeReachRefusal(outcome) {
  if (outcome?.source !== 'adapter' || outcome.truncated) return false;
  const { status, code, note, evidence } = outcome.result ?? {};
  const { changed, completed } = evidence ?? {};
  if (evidence?.truncated || (changed !== undefined && (!Array.isArray(changed) || changed.length !== 0)) ||
    (completed !== undefined && completed !== 0)) return false;
  // Rejection is pre-effect. Interrupted work needs an explicit zero-change receipt.
  return (status === 'rejected' && ['out_of_reach', 'too_far'].includes(code)) ||
    (status === 'failed' && (['out_of_reach', 'too_far'].includes(code) || (code === 'interrupted' && ['out_of_reach', 'too_far'].includes(note))) &&
      Array.isArray(changed) && completed === 0);
}

/** Centre of the action's target, from already-validated integer coordinates. */
export function approachTarget(op, args) {
  if (!BUILD_OPS.has(op) || ![args?.x, args?.y, args?.z].every(Number.isInteger)) return undefined;
  const mid = (a, b) => Number.isInteger(b) ? Math.floor((a + b) / 2) : a;
  // A flying helper must not arrive inside the block it will place. With r=1,
  // two blocks above keeps even the lowest arrival outside the target cube,
  // while the eye remains within four-block reach. Near the contract's Y=319
  // ceiling, approach from the west instead; its radius-one envelope also
  // clears the cell without asking goto to leave the world. Area ops own stances.
  if (op === 'mc.place') return args.y >= 318
    ? { x: args.x - 2, y: args.y, z: args.z, r: APPROACH_RADIUS }
    : { x: args.x, y: args.y + 2, z: args.z, r: APPROACH_RADIUS };
  return { x: mid(args.x, args.x2), y: mid(args.y, args.y2),
    z: mid(args.z, args.z2), r: APPROACH_RADIUS };
}

export async function actWithApproach({ act, op, args, deadline_s, playProfile, shouldContinue = () => true, onStep = () => {} }) {
  const outcome = await act(op, args, deadline_s);
  if (!shouldContinue() || playProfile !== 'creative-sandbox' || !isZeroChangeReachRefusal(outcome)) return outcome;
  const target = approachTarget(op, args);
  if (!target) return outcome;
  let moved;
  try { moved = await act('mc.goto', target, 10); } catch { return outcome; } // unadvertised/revoked: report the original refusal
  const ok = moved?.source === 'adapter' && moved.result?.status === 'done';
  onStep({ note: `auto-approach for ${op}: ${ok ? 'arrived' : 'failed'}`, op, target, ok });
  if (!ok || !shouldContinue()) return outcome;
  try { return await act(op, args, deadline_s); }
  catch (error) {
    if (error.steeringNotDispatched) return outcome; // The initial refusal really reached Paper.
    throw error;
  }
}