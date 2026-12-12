// Fast-loop recovery: in creative-sandbox a build action that Paper refused as
// out_of_reach is retried exactly once after moving the helper within reach,
// instead of burning a Slow planner round. Never loops and never widens scope.
const BUILD_OPS = new Set(['mc.place', 'mc.fill_area', 'mc.clear_area']);
const APPROACH_RADIUS = 2; // adapter reach is 4 blocks; stop comfortably inside it.

export const isOutOfReach = outcome => outcome?.source === 'adapter' &&
  (outcome.result?.code === 'out_of_reach' || outcome.result?.note === 'out_of_reach') &&
  ['rejected', 'failed'].includes(outcome.result?.status);

/** Centre of the action's target, from already-validated integer coordinates. */
export function approachTarget(op, args) {
  if (!BUILD_OPS.has(op) || ![args?.x, args?.y, args?.z].every(Number.isInteger)) return undefined;
  const mid = (a, b) => Number.isInteger(b) ? Math.floor((a + b) / 2) : a;
  return { x: mid(args.x, args.x2), y: mid(args.y, args.y2), z: mid(args.z, args.z2), r: APPROACH_RADIUS };
}

export async function actWithApproach({ act, op, args, deadline_s, playProfile, onStep = () => {} }) {
  const outcome = await act(op, args, deadline_s);
  if (playProfile !== 'creative-sandbox' || !isOutOfReach(outcome)) return outcome;
  const target = approachTarget(op, args);
  if (!target) return outcome;
  let moved;
  try { moved = await act('mc.goto', target, 10); } catch { return outcome; } // unadvertised/revoked: report the original refusal
  const ok = moved?.source === 'adapter' && moved.result?.status === 'done';
  onStep({ note: `auto-approach for ${op}: ${ok ? 'arrived' : 'failed'}`, op, target, ok });
  return ok ? act(op, args, deadline_s) : outcome;
}
