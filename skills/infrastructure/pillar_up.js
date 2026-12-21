async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const bx = Math.trunc(Number(p.x ?? Math.floor(pos.x)));
  const by = Math.trunc(Number(p.y ?? Math.floor(pos.y)));
  const bz = Math.trunc(Number(p.z ?? Math.floor(pos.z)));
  const height = Math.max(1, Math.min(16, Math.trunc(Number(p.height ?? 4))));
  const block = solid(p.block, 'minecraft:cobblestone');
  let placed = 0;
  for (let i = 0; i < height; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, placed };
    const mv = await ctx.act('mc.goto', { x: bx, y: by + i + 1, z: bz, r: 1 });
    if (failed(mv)) return { ok: false, reason: mv?.code || 'pillar_goto_failed', placed, receipt: mv };
    const pl = await ctx.act('mc.place', { x: bx, y: by + i, z: bz, block });
    if (failed(pl)) return { ok: false, reason: pl?.code || 'pillar_place_failed', placed, receipt: pl };
    placed++;
  }
  return { ok: true, base: { x: bx, y: by, z: bz }, placed, block };
}
