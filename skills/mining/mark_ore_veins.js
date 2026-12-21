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
  const limit = p.max_markers ?? 8, steps = p.scout_steps ?? 0;
  const marker = p.marker ?? 'minecraft:torch';
  if (!Number.isInteger(limit) || limit < 1 || limit > 16 || !Number.isInteger(steps) || steps < 0 || steps > 8 || !['minecraft:torch','minecraft:red_wool'].includes(marker)) return stop('invalid_params');
  const dirs = {north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]};
  const dir = p.dir ?? 'north';
  if (!dirs[dir]) return stop('invalid_direction');
  const ores = new Set(['minecraft:diamond_ore','minecraft:deepslate_diamond_ore','minecraft:emerald_ore','minecraft:deepslate_emerald_ore','minecraft:ancient_debris','minecraft:gold_ore','minecraft:deepslate_gold_ore']);
  const marked = new Set(), markers = [];
  for (let step = 0; step <= steps; step++) {
    if (ctx.signal.aborted) return stop('cancelled');
    const rows = await scan();
    if (!rows) return stop('scan_failed');
    for (const row of rows) {
      if (ctx.signal.aborted) return stop('cancelled');
      const ore = location(row), name = row.block ?? row.name;
      if (!ores.has(name) || !valid(ore) || marked.has(JSON.stringify(ore))) continue;
      if (await cell(ore.x,ore.y,ore.z) !== name) return stop('ore_changed_or_unknown');
      let placed = false;
      for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        if (ctx.signal.aborted) return stop('cancelled');
        const b = {x:ore.x+dx,y:ore.y,z:ore.z+dz};
        if (!air(await cell(b.x,b.y,b.z))) continue;
        const floor = await cell(b.x,b.y-1,b.z);
        if (!floor || air(floor) || fluid(floor) || ores.has(floor)) continue;
        const result = await act('mc.place',{...b,block:marker});
        if (!good(result)) return stop('marker_place_failed');
        markers.push({ore,marker:b}); marked.add(JSON.stringify(ore)); completed++; placed=true;
        break;
      }
      if (!placed) continue;
      if (completed >= limit) return {ok:true,completed,markers,limit_reached:true};
    }
    if (step === steps) break;
    const q = ctx.state()?.pos;
    if (!q) return stop('position_unknown');
    const [dx,dz] = dirs[dir], x = Math.floor(q.x)+dx, y = Math.floor(q.y), z = Math.floor(q.z)+dz;
    const floor = await cell(x,y-1,z);
    if (!floor || air(floor) || fluid(floor) || !air(await cell(x,y,z)) || !air(await cell(x,y+1,z))) return stop('scout_path_unsafe');
    const moved = await act('mc.goto',{x,y,z,r:1});
    if (!good(moved)) return stop('scout_move_failed');
  }
  return {ok:true,completed,markers};
}
