async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const dirMap = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const dir = dirMap[p.dir] ? p.dir : 'north';
  const [dx, dz] = dirMap[dir];
  const [px, pz] = dx !== 0 ? [0, 1] : [1, 0];
  const dy = p.mode === 'up' ? 1 : -1;
  const count = Math.max(1, Math.min(32, Math.trunc(Number(p.steps ?? 6))));
  const w = Math.max(1, Math.min(4, Math.trunc(Number(p.width ?? 2))));
  const stairBlock = p.stair_block ? solid(p.stair_block, null) : null;
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const sx = Math.floor(pos.x), sy = Math.floor(pos.y), sz = Math.floor(pos.z);
  let completed = 0;
  for (let i = 1; i <= count; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
    const cx = sx + dx * i;
    const cy = sy + dy * i;
    const cz = sz + dz * i;
    const ex = cx + px * (w - 1);
    const ez = cz + pz * (w - 1);
    const mv = await ctx.act('mc.goto', { x: cx - dx, y: cy - dy, z: cz - dz, r: 2 });
    if (failed(mv)) return { ok: false, reason: mv?.code || 'stair_approach_failed', completed, receipt: mv };
    const res = await ctx.act('mc.clear_area', {
      x: Math.min(cx, ex), y: cy, z: Math.min(cz, ez),
      x2: Math.max(cx, ex), y2: cy + 3, z2: Math.max(cz, ez),
      floor_y: cy - 1
    });
    if (failed(res)) return { ok: false, reason: res?.code || 'stair_clear_failed', completed, receipt: res };
    if (stairBlock) {
      for (let j = 0; j < w; j++) {
        if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
        const pl = await ctx.act('mc.place', { x: cx + px * j, y: cy - 1, z: cz + pz * j, block: stairBlock });
        if (failed(pl)) return { ok: false, reason: pl?.code || 'stair_place_failed', completed, receipt: pl };
      }
    }
    completed = i;
  }
  return { ok: true, dir, mode: dy < 0 ? 'down' : 'up', completed };
}
