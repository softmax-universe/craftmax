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
  const x = p.x ?? Math.floor(pos.x/16)*16, z = p.z ?? Math.floor(pos.z/16)*16;
  const y = p.y ?? Math.floor(pos.y), tiers = p.tiers ?? 1;
  if (![x,z,y,tiers].every(Number.isInteger) || Math.abs(x)>29999980 || Math.abs(z)>29999980 || tiers < 1 || tiers > 4 || y < -63 || y+tiers*4 > 319) return stop('invalid_params');
  // Three blocks of air per tier, with an untouched one-block spawning floor.
  // This clears geometry only: caller must independently establish slime-chunk identity.
  for (let tier = 0; tier < tiers; tier++) {
    if (ctx.signal.aborted) return stop('cancelled');
    const floor = y+tier*4-1;
    for (let row = 0; row < 16; row++) {
      if (ctx.signal.aborted) return stop('cancelled');
      const mv = await act('mc.goto', { x, y: floor+1, z: z+row, r: 1 });
      if (!good(mv)) return stop('approach_failed');
      const result = await act('mc.clear_area', { x, y: floor+1, z: z+row, x2: x+15, y2: floor+3, z2: z+row, floor_y: floor });
      if (!good(result) || result.evidence?.skipped > 0) return stop('chamber_incomplete');
      completed++;
    }
  }
  return { ok: true, completed, tiers, width: 16, height: 3, slime_chunk_verified: false };
}
