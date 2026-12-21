async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const w = Math.max(1, Math.min(16, Math.trunc(Number(p.width ?? 4))));
  const d = Math.max(1, Math.min(16, Math.trunc(Number(p.depth ?? w))));
  const levels = Math.max(1, Math.min(32, Math.trunc(Number(p.levels ?? 4))));
  const cx = Math.trunc(Number(p.x ?? Math.floor(pos.x)));
  const cz = Math.trunc(Number(p.z ?? Math.floor(pos.z)));
  const gq = await ctx.act('mc.query', { what: 'ground' });
  if (failed(gq)) return { ok: false, reason: 'ground_query_failed', receipt: gq };
  const ev = gq.evidence || gq.data || {};
  const surfaceY = Number.isInteger(p.surface_y)
    ? p.surface_y
    : (Number.isInteger(ev.ground_y) ? ev.ground_y : (Number.isInteger(ev.y) ? ev.y : Math.floor(pos.y) - 1));
  const minX = cx - Math.floor(w / 2);
  const maxX = minX + w - 1;
  const minZ = cz - Math.floor(d / 2);
  const maxZ = minZ + d - 1;
  const bottomY = surfaceY - levels + 1;
  let clearedLayers = 0;
  for (let top = surfaceY; top >= bottomY; top -= 2) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, clearedLayers };
    const bot = Math.max(bottomY, top - 1);
    const mv = await ctx.act('mc.goto', { x: minX, y: top + 1, z: minZ, r: 2 });
    if (failed(mv)) return { ok: false, reason: mv?.code || 'approach_failed', clearedLayers, receipt: mv };
    if (ctx.signal.aborted) return { ok: false, cancelled: true, clearedLayers };
    const res = await ctx.act('mc.clear_area', {
      x: minX, y: bot, z: minZ, x2: maxX, y2: top, z2: maxZ, floor_y: bot - 1
    });
    if (failed(res)) return { ok: false, reason: res?.code || 'clear_failed', clearedLayers, receipt: res };
    clearedLayers += (top - bot + 1);
  }
  return { ok: true, minX, maxX, minZ, maxZ, surfaceY, bottomY, clearedLayers };
}
