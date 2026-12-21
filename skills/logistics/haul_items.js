async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const src = p.source || { x: 0, y: 64, z: 0 };
  const dst = p.destination || { x: 4, y: 64, z: 0 };
  const item = typeof p.item === 'string' && p.item.includes(':') ? p.item : 'minecraft:oak_log';
  const targetCount = Math.max(1, Math.min(512, Math.trunc(Number(p.count ?? 16))));
  const manhattan = Math.abs(src.x - dst.x) + Math.abs(src.y - dst.y) + Math.abs(src.z - dst.z);
  if (manhattan <= 1) return { ok: false, reason: 'adjacent_or_identical_containers' };
  let delivered = 0;
  let trips = 0;
  while (delivered < targetCount && trips < 16) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, delivered, trips };
    const batch = Math.min(64, targetCount - delivered);
    const mv1 = await ctx.act('mc.goto', { x: src.x, y: src.y, z: src.z, r: 2 });
    if (failed(mv1)) return { ok: delivered > 0, reason: mv1?.code || 'goto_source_failed', delivered, trips };
    const tk = await ctx.act('mc.take', { x: src.x, y: src.y, z: src.z, item, count: batch });
    if (failed(tk)) return { ok: delivered > 0, reason: tk?.code || 'take_failed', delivered, trips };
    const movedIn = Number(tk?.evidence?.count ?? tk?.evidence?.moved ?? batch);
    if (movedIn <= 0) break;
    const mv2 = await ctx.act('mc.goto', { x: dst.x, y: dst.y, z: dst.z, r: 2 });
    if (failed(mv2)) return { ok: false, reason: mv2?.code || 'goto_dest_failed', delivered, inTransit: movedIn, trips };
    const st = await ctx.act('mc.store', { x: dst.x, y: dst.y, z: dst.z, item, count: movedIn });
    if (failed(st)) return { ok: false, reason: st?.code || 'store_failed', delivered, inTransit: movedIn, trips };
    delivered += Number(st?.evidence?.count ?? st?.evidence?.moved ?? movedIn);
    trips++;
  }
  return { ok: delivered > 0, item, delivered, targetCount, trips };
}
