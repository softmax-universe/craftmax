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
  // Single-cell projections cannot hide lava/water behind an occluding solid.
  // A truncated, unavailable or malformed view is unknown, never air.
  const cell = async (x,y,z) => {
    const r = await act('mc.query', { what: 'voxel_projection', min: {x,y,z}, max: {x,y,z} });
    const e = r?.evidence;
    if (good(r) && e?.truncated === false && e.top_view?.length === 1 && e.top_view[0]?.length === 1) {
      const name = e.legend?.[e.top_view[0]];
      return name === 'air' ? 'minecraft:air' : typeof name === 'string' && name.startsWith('minecraft:') ? name : null;
    }
    // Paper exposes visible cells through nearest_blocks, not voxel_projection.
    // Absence is unknown (never air); only an exact observed coordinate is usable.
    const visible = await act('mc.query', { what: 'nearest_blocks' });
    if (!good(visible) || !Array.isArray(visible.evidence?.blocks)) return null;
    const row = visible.evidence.blocks.find(b => (b.pos?.x ?? b.x) === x && (b.pos?.y ?? b.y) === y && (b.pos?.z ?? b.z) === z);
    const name = row?.block ?? row?.name;
    return typeof name === 'string' && name.startsWith('minecraft:') ? name : null;
  };
  const air = b => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(b);
  const fluid = b => b === 'minecraft:lava' || b === 'minecraft:water' || b === 'minecraft:bubble_column';
  const location = b => ({ x: b?.pos?.x ?? b?.x, y: b?.pos?.y ?? b?.y, z: b?.pos?.z ?? b?.z });
  const valid = b => [b.x,b.y,b.z].every(Number.isInteger);
  const scan = async () => {
    const r = await act('mc.query', { what: 'nearest_blocks' });
    return good(r) && Array.isArray(r.evidence?.blocks) ? r.evidence.blocks : null;
  };
  const safeDig = async (b, expected) => {
    const feet = ctx.state()?.pos;
    if (!feet || (Math.floor(feet.x) === b.x && Math.floor(feet.z) === b.z)) return false;
    const now = await cell(b.x,b.y,b.z);
    if (now !== expected) return false;
    const r = await act('mc.dig', { ...b, expectedBlock: expected });
    return good(r);
  };
  const b = { x:p.x, y:p.y, z:p.z }, limit = p.max_cycles ?? 16;
  if (!valid(b) || !Number.isInteger(limit) || limit < 1 || limit > 32 || b.y < -63 || b.y > 318 || Math.abs(b.x)>29999980 || Math.abs(b.z)>29999980) return stop('invalid_params');
  // Re-observe the same face after each physics settling interval; never step under it.
  for (let cycle = 0; cycle < limit; cycle++) {
    if (ctx.signal.aborted) return stop('cancelled');
    const name = await cell(b.x,b.y,b.z);
    const above = await cell(b.x,b.y+1,b.z);
    if (!name || !above || fluid(name) || fluid(above)) return stop('unknown_or_fluid');
    if (air(name)) {
      if (!air(above)) return stop('column_not_stable');
      await ctx.sleep(250);
      if (ctx.signal.aborted) return stop('cancelled');
      if (air(await cell(b.x,b.y,b.z)) && air(await cell(b.x,b.y+1,b.z))) return {ok:true,completed,stable:true};
      continue;
    }
    if (!['minecraft:gravel','minecraft:sand','minecraft:red_sand'].includes(name)) return stop('non_falling_obstruction');
    if (!await safeDig(b,name)) return stop('dig_failed_or_unsafe');
    completed++;
    await ctx.sleep(250);
  }
  return stop('cycle_limit_unstable');
}
