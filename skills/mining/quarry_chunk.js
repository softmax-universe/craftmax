async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const good = r => r && r.ok !== false && r.status === 'done';
  const stop = reason => ({ ok: false, reason, completed });
  let completed = 0;
  const act = async (op, args) => {
    if (ctx.signal.aborted) return null;
    return await ctx.act(op, args);
  };
  const initial = await act('mc.query', { what: 'nearest_blocks' });
  if (!good(initial)) return stop(ctx.signal.aborted ? 'cancelled' : 'scan_failed');
  const pos = ctx.state()?.pos;
  if (!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) return stop('position_unknown');
  const size = p.size ?? 16, depth = p.depth ?? 4;
  const x = p.x ?? Math.floor(pos.x), z = p.z ?? Math.floor(pos.z);
  const top = p.surface_y;
  if (![x,z,top,size,depth].every(Number.isInteger) || size < 6 || size > 16 || depth < 1 || depth > size-4 || top-depth < -64 || top > 319 || Math.abs(x)>29999980 || Math.abs(z)>29999980) return stop('invalid_params_or_surface_unknown');
  // One-block outer rim is never cleared; a descending edge ramp remains solid.
  // Each layer leaves the ramp's shallower predecessors intact for walking access.
  for (let layer = 0; layer < depth; layer++) {
    if (ctx.signal.aborted) return stop('cancelled');
    const y = top-layer;
    for (let col = 1; col < size-1; col++) {
      if (ctx.signal.aborted) return stop('cancelled');
      const startZ = col <= layer+1 ? z+2 : z+1;
      const mv = await act('mc.goto', { x: x+col, y: y+1, z: z+1, r: 1 });
      if (!good(mv)) return stop('approach_failed');
      const result = await act('mc.clear_area', { x: x+col, y, z: startZ, x2: x+col, y2: y, z2: z+size-2, floor_y: y-1 });
      if (!good(result) || result.evidence?.skipped > 0) return stop('layer_incomplete');
    }
    completed++;
  }
  return { ok: true, completed, size, perimeter_walkway: 1, ramp: { x: x+1, z: z+1 } };
}
