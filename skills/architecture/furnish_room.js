async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const x1 = Math.trunc(Number(p.x ?? Math.floor(pos.x)));
  const y1 = Math.trunc(Number(p.y ?? Math.floor(pos.y)));
  const z1 = Math.trunc(Number(p.z ?? Math.floor(pos.z)));
  const w = Math.max(3, Math.min(12, Math.trunc(Number(p.width ?? 5))));
  const d = Math.max(3, Math.min(12, Math.trunc(Number(p.depth ?? 5))));
  const x2 = x1 + w - 1, z2 = z1 + d - 1;
  const items = [
    { x: x1, y: y1, z: z1, block: 'minecraft:crafting_table' },
    { x: x1 + 1, y: y1, z: z1, block: 'minecraft:furnace' },
    { x: x2, y: y1, z: z1, block: 'minecraft:chest' },
    { x: x2, y: y1, z: z2, block: 'minecraft:bookshelf' },
    { x: x1, y: y1 + 1, z: z2, block: 'minecraft:lantern' }
  ];
  let placed = 0;
  for (const item of items) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, placed };
    const mv = await ctx.act('mc.goto', { x: Math.floor((x1 + x2) / 2), y: y1, z: Math.floor((z1 + z2) / 2), r: 3 });
    if (failed(mv)) return { ok: placed > 0, reason: mv?.code || 'furnish_goto_failed', placed };
    const r = await ctx.act('mc.place', item);
    if (!failed(r)) placed++;
  }
  return { ok: placed > 0, placed, room: { x1, y1, z1, x2, z2 } };
}
