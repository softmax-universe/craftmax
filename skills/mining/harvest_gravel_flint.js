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
  const height = p.max_height ?? 4, limit = p.max_blocks ?? 16;
  if (!Number.isInteger(height) || height < 1 || height > 8 || !Number.isInteger(limit) || limit < 1 || limit > 32) return stop('invalid_params');
  const rows = await scan();
  if (!rows) return stop('scan_failed');
  const target = rows.find(b => (b.block ?? b.name) === 'minecraft:gravel' && valid(location(b)));
  if (!target) return {ok:true,completed,exhausted_visible:true};
  const base = location(target);
  let top = base.y;
  for (let i = 1; i <= height; i++) {
    if (ctx.signal.aborted) return stop('cancelled');
    const name = await cell(base.x,base.y+i,base.z);
    if (!name || fluid(name)) return stop('unknown_or_fluid');
    if (air(name)) break;
    if (name !== 'minecraft:gravel' || i === height) return stop('column_too_tall_or_capped');
    top = base.y+i;
  }
  const q = ctx.state().pos;
  // Pillar beside, never inside or below, the falling column. Observe every cell.
  const sx = base.x + (q.x <= base.x ? -1 : 1), sz = base.z;
  const ground = Math.floor(q.y)-1;
  if (top < ground || top-ground > height) return stop('column_out_of_vertical_range');
  const support = await cell(sx,ground,sz);
  if (!support || air(support) || fluid(support) || ['minecraft:gravel','minecraft:sand','minecraft:red_sand'].includes(support)) return stop('unsafe_pillar_foundation');
  const approach = await act('mc.goto', {x:sx,y:ground+1,z:sz,r:1});
  if (!good(approach)) return stop('approach_failed');
  for (let y = ground+1; y <= top; y++) {
    if (ctx.signal.aborted) return stop('cancelled');
    if (!air(await cell(sx,y,sz)) || !air(await cell(sx,y+1,sz)) || !air(await cell(sx,y+2,sz))) return stop('pillar_headroom_blocked');
    const lifted = await act('mc.goto',{x:sx,y:y+1,z:sz,r:1});
    const feet = ctx.state()?.pos;
    if (!good(lifted) || !feet || Math.floor(feet.x)!==sx || Math.floor(feet.z)!==sz || feet.y < y+1) return stop('body_cannot_pillar');
    const placed = await act('mc.place',{x:sx,y,z:sz,block:'minecraft:cobblestone'});
    if (!good(placed)) return stop('pillar_place_failed');
  }
  for (let y = top; y >= base.y && completed < limit; y--) {
    if (ctx.signal.aborted) return stop('cancelled');
    if (!air(await cell(base.x,y+1,base.z))) return stop('falling_overhead');
    if (!await safeDig({x:base.x,y,z:base.z},'minecraft:gravel')) return stop('dig_failed_or_unsafe');
    completed++;
    await ctx.sleep(250);
  }
  // Adapter owns automatic drop collection; no claim of a particular flint yield.
  return {ok:true,completed,pillar_left:true,flint_yield:'random'};
}
