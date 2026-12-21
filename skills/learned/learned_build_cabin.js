async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const gq = await ctx.act('mc.query', { what: 'ground' });
  if (failed(gq)) return { ok: false, reason: 'ground_query_failed', receipt: gq };
  const gev = gq.evidence || gq.data || {};
  const groundY = Number.isInteger(gev.ground_y) ? gev.ground_y : Math.floor(pos.y) - 1;
  const x1 = Math.trunc(Number(p.x ?? Math.floor(pos.x) + 2));
  const y1 = Math.trunc(Number(p.y ?? groundY + 1));
  const z1 = Math.trunc(Number(p.z ?? Math.floor(pos.z) + 2));
  const w = Math.max(5, Math.min(12, Math.trunc(Number(p.width ?? 6))));
  const d = Math.max(5, Math.min(12, Math.trunc(Number(p.depth ?? 6))));
  const h = Math.max(4, Math.min(8, Math.trunc(Number(p.height ?? 5))));
  const wall = solid(p.wall_block, 'minecraft:oak_planks');
  const floor = solid(p.floor_block, 'minecraft:cobblestone');
  const roof = solid(p.roof_block, 'minecraft:spruce_planks');
  const x2 = x1 + w - 1, z2 = z1 + d - 1, yTop = y1 + h - 1;
  const cl = await ctx.act('mc.clear_area', { x: x1, y: y1, z: z1, x2, y2: yTop + 1, z2, floor_y: y1 - 1 });
  if (failed(cl)) return { ok: false, reason: cl?.code || 'cabin_clear_failed', receipt: cl };
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const fl = await ctx.act('mc.fill_area', { x: x1, y: y1, z: z1, x2, y2: y1, z2, block: floor });
  if (failed(fl)) return { ok: false, reason: fl?.code || 'floor_failed', receipt: fl };
  const walls = [
    { x: x1, y: y1 + 1, z: z1, x2, y2: yTop - 1, z2: z1 },
    { x: x1, y: y1 + 1, z: z2, x2, y2: yTop - 1, z2 },
    { x: x1, y: y1 + 1, z: z1 + 1, x2: x1, y2: yTop - 1, z2: z2 - 1 },
    { x: x2, y: y1 + 1, z: z1 + 1, x2, y2: yTop - 1, z2: z2 - 1 }
  ];
  for (const box of walls) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    const r = await ctx.act('mc.fill_area', { ...box, block: wall });
    if (failed(r)) return { ok: false, reason: r?.code || 'wall_failed', receipt: r };
  }
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const rf = await ctx.act('mc.fill_area', { x: x1, y: yTop, z: z1, x2, y2: yTop, z2, block: roof });
  if (failed(rf)) return { ok: false, reason: rf?.code || 'roof_failed', receipt: rf };
  const doorX = Math.floor((x1 + x2) / 2);
  for (const dy of [1, 2]) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    const dg = await ctx.act('mc.dig', { x: doorX, y: y1 + dy, z: z1 });
    if (failed(dg)) return { ok: false, reason: dg?.code || 'door_cut_failed', receipt: dg };
  }
  for (const t of [{ x: x1 + 1, y: y1 + 2, z: z1 + 1 }, { x: x2 - 1, y: y1 + 2, z: z2 - 1 }]) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    const tp = await ctx.act('mc.place', { ...t, block: 'minecraft:torch' });
    if (failed(tp)) return { ok: false, reason: tp?.code || 'torch_place_failed', receipt: tp };
  }
  return { ok: true, bounds: { x1, y1, z1, x2, yTop, z2 }, doorway: { x: doorX, y: y1 + 1, z: z1 } };
}
