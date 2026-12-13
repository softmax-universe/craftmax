// Pure geometry validation used by the native many-body bridge. Assignment,
// overlap fencing, cancellation, and reports are owned by Coglet's WAL.
const axes = ['x', 'y', 'z'];
const areaOps = new Set(['mc.fill_area', 'mc.clear_area']);

export function areaBox(op, args, maxVolume = 96) {
  if (!areaOps.has(op) || !args || args.hollow === true) return;
  const box = { ...args };
  let volume = 1;
  for (const axis of axes) {
    const end = axis + '2', a = args[axis], b = args[end];
    const min = axis === 'y' ? -2048 : -30000000, max = axis === 'y' ? 2047 : 30000000;
    if (![a, b].every(n => Number.isInteger(n) && n >= min && n <= max)) return;
    box[axis] = Math.min(a, b);
    box[end] = Math.max(a, b);
    volume *= box[end] - box[axis] + 1;
  }
  if (volume <= maxVolume) return box;
}
