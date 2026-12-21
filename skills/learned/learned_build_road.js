async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const x1 = Math.trunc(Number(p.x1 ?? Math.floor(pos.x)));
  const z1 = Math.trunc(Number(p.z1 ?? Math.floor(pos.z)));
  const x2 = Math.trunc(Number(p.x2 ?? x1 + 6));
  const z2 = Math.trunc(Number(p.z2 ?? z1));
  const w = Math.max(1, Math.min(5, Math.trunc(Number(p.width ?? 3))));
  const half = Math.floor(w / 2);
  const block = solid(p.block, 'minecraft:cobblestone');
  const totalSteps = Math.min(64, Math.max(1, Math.abs(x2 - x1) + Math.abs(z2 - z1)));
  let placedSegments = 0;
  for (let i = 0; i <= totalSteps; i += 2) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, placedSegments };
    const t = i / totalSteps;
    const cx = Math.round(x1 + (x2 - x1) * t);
    const cz = Math.round(z1 + (z2 - z1) * t);
    const curY = Math.floor((ctx.state()?.pos?.y) ?? pos.y);
    const mv = await ctx.act('mc.goto', { x: cx, y: curY, z: cz, r: 2 });
    if (failed(mv)) return { ok: false, reason: mv?.code || 'road_goto_failed', placedSegments, receipt: mv };
    const gq = await ctx.act('mc.query', { what: 'ground' });
    if (failed(gq)) return { ok: false, reason: 'ground_query_failed', placedSegments, receipt: gq };
    const gev = gq.evidence || gq.data || {};
    const gy = Number.isInteger(gev.ground_y) ? gev.ground_y : curY - 1;
    const cl = await ctx.act('mc.clear_area', {
      x: cx - half, y: gy + 1, z: cz - half,
      x2: cx + half, y2: gy + 3, z2: cz + half, floor_y: gy
    });
    if (failed(cl)) return { ok: false, reason: cl?.code || 'road_clear_failed', placedSegments, receipt: cl };
    const fl = await ctx.act('mc.fill_area', {
      x: cx - half, y: gy + 1, z: cz - half,
      x2: cx + half, y2: gy + 1, z2: cz + half, block
    });
    if (failed(fl)) return { ok: false, reason: fl?.code || 'road_fill_failed', placedSegments, receipt: fl };
    placedSegments++;
  }
  return { ok: true, from: { x: x1, z: z1 }, to: { x: x2, z: z2 }, width: w, block, placedSegments };
}
