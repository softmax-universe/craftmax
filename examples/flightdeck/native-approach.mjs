// Fast-loop recovery: in creative-sandbox a build action that Paper refused as
// out_of_reach is retried exactly once after moving the helper within reach,
// instead of burning a Slow planner round. Never loops and never widens scope.
// Host-only envelope: Paper still authorizes every <=96-cell adapter action.
export const CLEAR_LIMIT = 6144;
export function clearBox(args) {
  const box = { ...args };
  let volume = 1;
  for (const k of ['x', 'y', 'z']) {
    const lo = k === 'y' ? -2048 : -30000000, hi = k === 'y' ? 2047 : 30000000;
    if (![args?.[k], args?.[k + '2']].every(n => Number.isInteger(n) && n >= lo && n <= hi)) return;
    box[k] = Math.min(args[k], args[k + '2']);
    box[k + '2'] = Math.max(args[k], args[k + '2']);
    volume *= box[k + '2'] - box[k] + 1;
  }
  if (!Number.isInteger(args.floor_y) || args.floor_y < -2048 || args.floor_y > 2047 || volume > CLEAR_LIMIT) return;
  return { box, volume };
}

export function clearChunks(box) {
  const chunks = [];
  // Top-down layers avoid digging supports before their canopy. Disjoint XZ
  // stripes are delegated by NativeParcels before entering this serial loop.
  for (let y = box.y2; y > box.floor_y && y >= box.y; y--)
    for (let x = box.x; x <= box.x2; x += 8)
      for (let z = box.z; z <= box.z2; z += 12)
        chunks.push({ ...box, x, x2: Math.min(x + 7, box.x2), y, y2: y,
          z, z2: Math.min(z + 11, box.z2) });
  return chunks;
}

export async function clearBulk({ args, execute, shouldContinue }) {
  const parsed = clearBox(args);
  if (!parsed) throw Error('Invalid host clear_area envelope');
  const chunks = clearChunks(parsed.box);
  const evidence = { bounds: parsed.box, completed: 0, chunks_completed: 0, chunks_total: chunks.length, skipped_summary: {} };
  const result = (status, code) => {
    // Distinct skip codes retain the guest completion fence without cell lists.
    evidence.skipped = Object.keys(evidence.skipped_summary).map(code => ({ code }));
    return { source: 'coordinator', result: { status, code, evidence } };
  };
  for (const chunk of chunks) {
    if (!shouldContinue()) return result('cancelled', 'clear_interrupted');
    let receipt;
    try { receipt = await execute(chunk); }
    catch (error) {
      // A suppressed later send cannot erase earlier confirmed adapter effects.
      // Preserve first-send suppression for the guest's not-dispatched path.
      if (!error.steeringNotDispatched || evidence.chunks_completed === 0) throw error;
      return result('cancelled', 'clear_interrupted');
    }
    const e = receipt.result?.evidence;
    // Count only confirmed effects, never requested volume. Keep receipts small.
    if (receipt.source === 'adapter') {
      evidence.completed += Number.isInteger(e?.completed) ? e.completed : 0;
      for (const skip of e?.skipped ?? []) {
        const code = skip.code ?? 'unknown';
        evidence.skipped_summary[code] = (evidence.skipped_summary[code] ?? 0) + 1;
      }
    }
    if (receipt.source !== 'adapter' || receipt.result?.status !== 'done') {
      evidence.failure = { source: receipt.source, status: receipt.result?.status, code: receipt.result?.code };
      return result(receipt.source === 'adapter' ? receipt.result?.status ?? 'uncertain' : 'uncertain', 'clear_incomplete');
    }
    evidence.chunks_completed++;
  }
  return result('done', 'area_cleared');
}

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
// Preserve per-chunk evidence in world memory without expanding the executor.
export async function rememberClearChunk(worker, op, args, receipt, turn, current) {
  worker.observeBuild({ op, args, receipt, turn });
  await worker.rememberReceipt(op, args, receipt, current);
}
