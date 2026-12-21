async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const dirMap = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const dir = dirMap[p.dir] ? p.dir : 'north';
  const [dx, dz] = dirMap[dir];
  const [px, pz] = dx !== 0 ? [0, 1] : [1, 0];
  const len = Math.max(1, Math.min(24, Math.trunc(Number(p.length ?? 8))));
  const w = Math.max(1, Math.min(5, Math.trunc(Number(p.width ?? 3))));
  const half = Math.floor(w / 2);
  const block = typeof p.block === 'string' && p.block.includes(':') ? p.block : 'minecraft:oak_planks';
  const rail = typeof p.rail_block === 'string' && p.rail_block.includes(':') ? p.rail_block : null;
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const sx = Math.floor(pos.x), sy = Math.floor(pos.y) - 1, sz = Math.floor(pos.z);
  let built = 0;
  for (let i = 1; i <= len; i += 2) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, built };
    const end = Math.min(len, i + 1);
    const ax = sx + dx * i - px * half, az = sz + dz * i - pz * half;
    const bx = sx + dx * end + px * (w - 1 - half), bz = sz + dz * end + pz * (w - 1 - half);
    await ctx.act('mc.goto', { x: sx + dx * (i - 1), y: sy + 1, z: sz + dz * (i - 1), r: 2 });
    const fl = await ctx.act('mc.fill_area', {
      x: Math.min(ax, bx), y: sy, z: Math.min(az, bz),
      x2: Math.max(ax, bx), y2: sy, z2: Math.max(az, bz), block
    });
    if (failed(fl)) return { ok: false, reason: fl?.code || 'bridge_deck_failed', built, receipt: fl };
    if (rail && w >= 3) {
      for (let k = i; k <= end; k++) {
        await ctx.act('mc.place', { x: sx + dx * k - px * half, y: sy + 1, z: sz + dz * k - pz * half, block: rail });
        await ctx.act('mc.place', { x: sx + dx * k + px * (w - 1 - half), y: sy + 1, z: sz + dz * k + pz * (w - 1 - half), block: rail });
      }
    }
    built = end;
  }
  return { ok: true, dir, length: built, width: w, block };
}
