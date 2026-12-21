async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const gq = await ctx.act('mc.query', { what: 'ground' });
  const gev = gq?.evidence || gq?.data || {};
  const x1 = Math.trunc(Number(p.x ?? Math.floor(pos.x) + 2));
  const y1 = Math.trunc(Number(p.y ?? (Number.isInteger(gev.ground_y) ? gev.ground_y : Math.floor(pos.y) - 1)));
  const z1 = Math.trunc(Number(p.z ?? Math.floor(pos.z) + 2));
  const w = Math.max(5, Math.min(12, Math.trunc(Number(p.width ?? 6))));
  const d = Math.max(5, Math.min(12, Math.trunc(Number(p.depth ?? 6))));
  const h = Math.max(4, Math.min(8, Math.trunc(Number(p.height ?? 5))));
  const wall = typeof p.wall_block === 'string' && p.wall_block.includes(':') ? p.wall_block : 'minecraft:oak_planks';
  const floor = typeof p.floor_block === 'string' && p.floor_block.includes(':') ? p.floor_block : 'minecraft:cobblestone';
  const roof = typeof p.roof_block === 'string' && p.roof_block.includes(':') ? p.roof_block : 'minecraft:spruce_planks';
  const x2 = x1 + w - 1, z2 = z1 + d - 1, yTop = y1 + h - 1;
  await ctx.act('mc.clear_area', { x: x1, y: y1 + 1, z: z1, x2, y2: yTop + 1, z2, floor_y: y1 });
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const fl = await ctx.act('mc.fill_area', { x: x1, y: y1, z: z1, x2, y2: y1, z2, block: floor });
  if (failed(fl)) return { ok: false, reason: 'floor_failed', receipt: fl };
  const walls = [
    { x: x1, y: y1 + 1, z: z1, x2, y2: yTop - 1, z2: z1 },
    { x: x1, y: y1 + 1, z: z2, x2, y2: yTop - 1, z2 },
    { x: x1, y: y1 + 1, z: z1 + 1, x2: x1, y2: yTop - 1, z2: z2 - 1 },
    { x: x2, y: y1 + 1, z: z1 + 1, x2, y2: yTop - 1, z2: z2 - 1 }
  ];
  for (const box of walls) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    const r = await ctx.act('mc.fill_area', { ...box, block: wall });
    if (failed(r)) return { ok: false, reason: 'wall_failed', receipt: r };
  }
  const rf = await ctx.act('mc.fill_area', { x: x1, y: yTop, z: z1, x2, y2: yTop, z2, block: roof });
  if (failed(rf)) return { ok: false, reason: 'roof_failed', receipt: rf };
  const doorX = Math.floor((x1 + x2) / 2);
  await ctx.act('mc.dig', { x: doorX, y: y1 + 1, z: z1 });
  await ctx.act('mc.dig', { x: doorX, y: y1 + 2, z: z1 });
  await ctx.act('mc.place', { x: x1 + 1, y: y1 + 2, z: z1 + 1, block: 'minecraft:torch' });
  await ctx.act('mc.place', { x: x2 - 1, y: y1 + 2, z: z2 - 1, block: 'minecraft:torch' });
  return { ok: true, bounds: { x1, y1, z1, x2, yTop, z2 }, doorway: { x: doorX, y: y1 + 1, z: z1 } };
}
