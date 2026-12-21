async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const bx = Math.trunc(Number(p.x ?? Math.floor(pos.x)));
  const by = Math.trunc(Number(p.y ?? Math.floor(pos.y)));
  const bz = Math.trunc(Number(p.z ?? Math.floor(pos.z)));
  const height = Math.max(1, Math.min(16, Math.trunc(Number(p.height ?? 4))));
  const block = typeof p.block === 'string' && p.block.includes(':') ? p.block : 'minecraft:cobblestone';
  let placed = 0;
  for (let i = 0; i < height; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, placed };
    await ctx.act('mc.goto', { x: bx, y: by + i + 1, z: bz, r: 1 });
    const pl = await ctx.act('mc.place', { x: bx, y: by + i, z: bz, block });
    if (failed(pl)) return { ok: false, reason: pl?.code || 'pillar_place_failed', placed, receipt: pl };
    placed++;
  }
  return { ok: true, base: { x: bx, y: by, z: bz }, placed, block };
}
