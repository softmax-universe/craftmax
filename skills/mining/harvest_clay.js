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
  const limit = p.max_blocks ?? 16, depth = p.max_depth ?? 2;
  if (!Number.isInteger(limit) || limit < 1 || limit > 32 || !Number.isInteger(depth) || depth < 1 || depth > 3) return stop('invalid_params');
  // No underwater navigation: mine reachable riverbed from an observed dry bank.
  const breathing = async () => {
    const st = ctx.state() || {}, q = st.pos;
    // The adapter does not expose an oxygen counter. Stay completely dry
    // rather than interpreting a missing telemetry field as breathable water.
    if (!q || ![q.x,q.y,q.z].every(Number.isFinite)) return false;
    const feet = await cell(Math.floor(q.x),Math.floor(q.y),Math.floor(q.z));
    const head = await cell(Math.floor(q.x),Math.floor(q.y)+1,Math.floor(q.z));
    return air(feet) && air(head);
  };
  const visited = new Set();
  for (let round = 0; round < limit; round++) {
    if (ctx.signal.aborted) return stop('cancelled');
    if (!await breathing()) return stop('oxygen_or_dry_headroom_unconfirmed');
    const rows = await scan();
    if (!rows) return stop('scan_failed');
    const feet = ctx.state().pos;
    const target = rows.find(b => (b.block ?? b.name) === 'minecraft:clay' && valid(location(b)) && location(b).y >= Math.floor(feet.y)-depth && location(b).y < Math.floor(feet.y) && !visited.has(JSON.stringify(location(b))));
    if (!target) return { ok: true, completed, exhausted_shallow: true };
    const b = location(target);
    if (!await breathing() || !await safeDig(b,'minecraft:clay')) return stop('dig_failed_or_unsafe');
    visited.add(JSON.stringify(b)); completed++;
  }
  return { ok: true, completed, limit_reached: true };
}
