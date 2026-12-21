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
  const limit = p.max_blocks ?? 8;
  if (!Number.isInteger(limit) || limit < 1 || limit > 16) return stop('invalid_params');
  const visited = new Set();
  for (let round = 0; round < limit; round++) {
    if (ctx.signal.aborted) return stop('cancelled');
    const rows = await scan();
    if (!rows) return stop('scan_failed');
    const target = rows.find(b => (b.block ?? b.name) === 'minecraft:obsidian' && valid(location(b)) && !visited.has(JSON.stringify(location(b))));
    if (!target) return { ok: true, completed, exhausted_visible: true };
    const b = location(target);
    // Refuse hidden/unknown undersides, air pockets, or any exposed fluid neighbor.
    for (const [dx,dy,dz] of [[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0]]) {
      if (ctx.signal.aborted) return stop('cancelled');
      const seen = await cell(b.x+dx,b.y+dy,b.z+dz);
      const solidSupport = ['minecraft:stone','minecraft:deepslate','minecraft:bedrock','minecraft:obsidian','minecraft:crying_obsidian','minecraft:cobblestone','minecraft:cobbled_deepslate','minecraft:granite','minecraft:diorite','minecraft:andesite','minecraft:tuff','minecraft:basalt','minecraft:blackstone'];
      if (!seen || fluid(seen) || (dy === -1 && !solidSupport.includes(seen))) return stop('lava_or_unknown_surroundings');
    }
    if (!await safeDig(b, 'minecraft:obsidian')) return stop('dig_failed_or_unsafe');
    visited.add(JSON.stringify(b)); completed++;
  }
  return { ok: true, completed, limit_reached: true };
}
