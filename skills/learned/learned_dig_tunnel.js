async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const dirMap = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const dir = dirMap[p.dir] ? p.dir : 'north';
  const [dx, dz] = dirMap[dir];
  const [px, pz] = dx !== 0 ? [0, 1] : [1, 0];
  const w = Math.max(1, Math.min(8, Math.trunc(Number(p.width ?? 3))));
  const h = Math.max(2, Math.min(8, Math.trunc(Number(p.height ?? 3))));
  const len = Math.max(1, Math.min(48, Math.trunc(Number(p.length ?? 8))));
  const step = Math.max(1, Math.min(4, Math.trunc(Number(p.step ?? 2))));
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const sx = Math.trunc(Number(p.start_x ?? Math.floor(pos.x)));
  const sy = Math.trunc(Number(p.start_y ?? Math.floor(pos.y)));
  const sz = Math.trunc(Number(p.start_z ?? Math.floor(pos.z)));
  const half = Math.floor(w / 2);
  let dug = 0;
  for (let offset = 1; offset <= len; offset += step) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, dug };
    const end = Math.min(len, offset + step - 1);
    const standX = sx + dx * Math.max(0, offset - 1);
    const standZ = sz + dz * Math.max(0, offset - 1);
    const mv = await ctx.act('mc.goto', { x: standX, y: sy, z: standZ, r: 2 });
    if (failed(mv)) return { ok: false, reason: mv?.code || 'tunnel_approach_failed', dug, receipt: mv };
    if (ctx.signal.aborted) return { ok: false, cancelled: true, dug };
    const ax = sx + dx * offset - px * half;
    const az = sz + dz * offset - pz * half;
    const bx = sx + dx * end + px * (w - 1 - half);
    const bz = sz + dz * end + pz * (w - 1 - half);
    const res = await ctx.act('mc.clear_area', {
      x: Math.min(ax, bx), y: sy, z: Math.min(az, bz),
      x2: Math.max(ax, bx), y2: sy + h - 1, z2: Math.max(az, bz),
      floor_y: sy - 1
    });
    if (failed(res)) return { ok: false, reason: res?.code || 'tunnel_slice_failed', dug, receipt: res };
    dug = end;
  }
  return { ok: true, dir, width: w, height: h, length: dug, start: { x: sx, y: sy, z: sz } };
}
