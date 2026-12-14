// Fast-loop recovery: in creative-sandbox a build action that Paper refused as
// out_of_reach is retried exactly once after moving the helper within reach,
// instead of burning a Slow planner round. Never loops and never widens scope.
const BUILD_OPS = new Set(['mc.place', 'mc.fill_area', 'mc.clear_area']);
// Goto arrival measures feet, while place also checks eye-to-cell visibility.
// Radius 2 can stop behind the preceding bench row: arrive at the target cell
// instead of treating a nearby (but still occluded) pose as a usable stance.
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
  return { x: mid(args.x, args.x2), y: mid(args.y, args.y2), z: mid(args.z, args.z2), r: APPROACH_RADIUS };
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
// Persistent follow is a host-owned sequence of bounded adapter tasks. Renew only
// a confirmed duration expiry, never an uncertain receipt or owner/transport loss.
// Every slice uses the existing live body lease; Stop/steering revokes that lease.
export const FOLLOW_SLICE_S = 30;

const sliceExpired = outcome => outcome?.source === 'adapter' &&
  outcome.result?.status === 'done' && outcome.result?.code === 'deadline_reached';

/** Omitted seconds persists until revoked; explicit seconds is one exact task. */
export async function actFollow({ act, args, shouldContinue = () => true }) {
  if (Object.hasOwn(args, 'seconds')) return act('mc.follow', args, Math.max(10, args.seconds));
  let outcome = { source: 'local', disposition: 'not_dispatched' };
  while (shouldContinue()) {
    outcome = await act('mc.follow', { ...args, seconds: FOLLOW_SLICE_S }, FOLLOW_SLICE_S);
    if (!sliceExpired(outcome)) break;
  }
  return outcome;
}