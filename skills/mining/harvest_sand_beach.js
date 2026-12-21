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
  const x = p.x ?? Math.floor(pos.x), z = p.z ?? Math.floor(pos.z);
  const size = p.size ?? 4, layers = p.layers ?? 1, top = p.surface_y, waterline = p.waterline_y;
  if (![x,z,size,layers,top,waterline].every(Number.isInteger) || size < 1 || size > 16 || layers < 1 || layers > 4 || top-layers+1 <= waterline || top > 319 || waterline < -64 || Math.abs(x)>29999980 || Math.abs(z)>29999980) return stop('invalid_bounds_or_waterline');
  for (let layer = 0; layer < layers; layer++) {
    if (ctx.signal.aborted) return stop('cancelled');
    for (let dx = 0; dx < size; dx++) {
      if (ctx.signal.aborted) return stop('cancelled');
      for (let dz = 0; dz < size; dz++) {
        if (ctx.signal.aborted) return stop('cancelled');
        const b = {x:x+dx,y:top-layer,z:z+dz};
        const name = await cell(b.x,b.y,b.z);
        if (name === null) return stop('unknown_cell');
        if (!['minecraft:sand','minecraft:red_sand'].includes(name)) continue;
        for (const [ax,ay,az] of [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]]) {
          if (ctx.signal.aborted) return stop('cancelled');
          const neighbor = await cell(b.x+ax,b.y+ay,b.z+az);
          if (!neighbor || fluid(neighbor)) return stop('waterline_or_unknown_neighbor');
          if (ay === 1 && !air(neighbor)) return stop('buried_sand');
        }
        if (!await safeDig(b,name)) return stop('dig_failed_or_unsafe');
        completed++;
      }
    }
  }
  return { ok: true, completed, layers, waterline_y: waterline };
}
