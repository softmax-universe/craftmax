// Fast-loop recovery: in creative-sandbox a build action that Paper refused as
// out_of_reach is retried exactly once after moving the helper within reach,
// instead of burning a Slow planner round. Never loops and never widens scope.
import { clearBox, clearBulk } from './native-clear.mjs';

const BUILD_OPS = new Set(['mc.place', 'mc.fill_area', 'mc.clear_area']);
const APPROACH_RADIUS = 2; // adapter reach is 4 blocks; stop comfortably inside it.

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

export async function actWithApproach(options) {
  const { op, args, playProfile, shouldContinue = () => true } = options;
  const parsed = op === 'mc.clear_area' && clearBox(args);
  if (op === 'mc.clear_area' && ['x', 'y', 'z', 'x2', 'y2', 'z2'].every(k => Object.hasOwn(args, k)) && !parsed)
    throw Error('Invalid host clear_area envelope');
  if (parsed && parsed.volume > 96) {
    if (playProfile !== 'creative-sandbox') throw Error('Bulk clearing requires creative-sandbox');
    return clearBulk({ args, shouldContinue, execute: async chunk => {
      const receipt = await actSingle({ ...options, args: chunk });
      await options.onChunk?.(chunk, receipt);
      return receipt;
    } });
  }
  return actSingle(options);
}

async function actSingle({ act, op, args, deadline_s, playProfile, shouldContinue = () => true, onStep = () => {} }) {
  if (!shouldContinue()) return { source: 'local', result: { status: 'cancelled', code: 'clear_interrupted' } };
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
