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
    const receipt = await execute(chunk);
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
