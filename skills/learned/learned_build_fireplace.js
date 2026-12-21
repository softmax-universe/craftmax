async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const cx = Math.trunc(Number(p.x ?? Math.floor(pos.x)));
  const cy = Math.trunc(Number(p.y ?? Math.floor(pos.y)));
  const cz = Math.trunc(Number(p.z ?? Math.floor(pos.z)));
  const dirMap = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const facing = dirMap[p.facing] ? p.facing : 'south';
  const [fx, fz] = dirMap[facing];
  const [rx, rz] = fx !== 0 ? [0, 1] : [1, 0];
  const chimney = Math.max(2, Math.min(8, Math.trunc(Number(p.chimney_height ?? 4))));
  const stone = typeof p.stone_block === 'string' && p.stone_block.includes(':') ? p.stone_block : 'minecraft:stone_bricks';
  await ctx.act('mc.goto', { x: cx + fx * 2, y: cy, z: cz + fz * 2, r: 2 });
  const placements = [
    { x: cx - rx, y: cy, z: cz - rz, block: stone },
    { x: cx + rx, y: cy, z: cz + rz, block: stone },
    { x: cx - rx, y: cy + 1, z: cz - rz, block: stone },
    { x: cx + rx, y: cy + 1, z: cz + rz, block: stone },
    { x: cx - rx, y: cy + 2, z: cz - rz, block: stone },
    { x: cx, y: cy + 2, z: cz, block: stone },
    { x: cx + rx, y: cy + 2, z: cz + rz, block: stone },
    { x: cx - fx, y: cy, z: cz - fz, block: stone },
    { x: cx - fx, y: cy + 1, z: cz - fz, block: stone },
    { x: cx, y: cy, z: cz, block: 'minecraft:campfire' }
  ];
  for (let h = 3; h <= chimney + 1; h++) {
    placements.push({ x: cx, y: cy + h, z: cz, block: stone });
  }
  let placed = 0;
  for (const pl of placements) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, placed };
    const r = await ctx.act('mc.place', pl);
    if (!failed(r)) placed++;
  }
  return { ok: placed > 0, placed, hearth: { x: cx, y: cy, z: cz }, facing };
}
