async function run(ctx, params) {
  const { crop = 'wheat', batch = 16, max_batches = 4, keep = 0, deposit = true } = params ?? {};
  const items = { wheat: 'wheat', carrots: 'carrot', potatoes: 'potato', beetroots: 'beetroot' };
  const valid = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  if (typeof crop !== 'string' || !Object.hasOwn(items, crop) || !valid(batch, 1, 64) || !valid(max_batches, 1, 8) ||
      !valid(keep, 0, 64) || typeof deposit !== 'boolean') return { ok: false, reason: 'invalid_params' };
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const ops = ctx.state()?.capabilities?.ops;
  if (Array.isArray(ops) && (!ops.includes('mc.harvest') || (deposit && !ops.includes('mc.store'))))
    return { ok: false, reason: 'unsupported' };
  const item = 'minecraft:' + items[crop];
  let batches = 0, harvested = 0, replanted = 0, stored = 0;
  const result = reason => ({ ok: !reason, reason, crop, batches, harvested, replanted, stored,
    cancelled: ctx.signal.aborted });
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw new Error('cancelled');
    const r = await ctx.act(op, args);
    if (ctx.signal.aborted) throw new Error('cancelled');
    if (r?.status !== 'done' || r.ok === false) {
      // An interrupted harvest may have committed part of the batch.
      const e = r?.evidence;
      if (op === 'mc.harvest' && valid(e?.changed, 1, batch) && valid(e.replanted, 0, e.changed)) {
        harvested += e.changed;
        replanted += e.replanted;
        throw new Error('harvest_interrupted');
      }
      throw new Error(r?.code || 'act_failed');
    }
    return r.evidence ?? {};
  };
  const stock = async () => {
    const { inventory } = await act('mc.query', { what: 'inventory' });
    if (!Array.isArray(inventory) || inventory.some(s => !s?.item || !Number.isInteger(s.count) || s.count <= 0))
      throw new Error('invalid_inventory');
    return inventory.reduce((n, s) => n + (s.item === item ? s.count : 0), 0);
  };
  try {
    const before = deposit ? await stock() : 0;
    for (let i = 0; i < max_batches; i++) {
      // The wire reports counts, not harvested positions. Never sow arbitrary nearby soil.
      let e;
      try { e = await act('mc.harvest', { crop, count: batch, replant: true }); }
      catch (error) {
        if (error.message === 'none_found' && harvested) break;
        throw error;
      }
      if (!valid(e.changed, 1, batch) || !valid(e.replanted, 0, e.changed)) return result('invalid_harvest_receipt');
      harvested += e.changed;
      replanted += e.replanted;
      batches++;
      if (e.changed !== e.replanted) return result('replant_incomplete');
      if (e.changed < batch) break;
    }
    if (!deposit) return result(null);
    // Keep prior stock and the requested reserve. Drops vary and planting can consume produce.
    const reserve = Math.max(before, keep);
    const surplus = (await stock()) - reserve;
    if (surplus <= 0) return result(null);
    const { blocks } = await act('mc.query', { what: 'nearest_blocks' });
    const pos = ctx.state()?.pos;
    if (!pos) return result('missing_position');
    const distance = p => Math.hypot(p.x - pos.x, p.y - pos.y, p.z - pos.z);
    const chest = (blocks ?? []).filter(b => b?.pos && ['minecraft:chest', 'minecraft:barrel', 'minecraft:trapped_chest'].includes(b.block))
      .map(b => b.pos).sort((a, b) => distance(a) - distance(b))[0];
    if (!chest) return result('no_chest_visible');
    const { x, y, z } = chest;
    await act('mc.goto', { x, y, z, r: 2 });
    let remaining = Math.min(surplus, (await stock()) - reserve);
    if (remaining <= 0) return result('stock_changed');
    while (remaining > 0) {
      const batchCount = Math.min(64, remaining);
      const moved = await act('mc.store', { x, y, z, item, count: batchCount });
      if (moved.item !== item || !valid(moved.count, 1, batchCount)) return result('invalid_store_receipt');
      stored += moved.count;
      remaining -= moved.count;
      if (moved.count < batchCount) break;
    }
    return result(stored === surplus ? null : 'partial_store');
  } catch (error) {
    return result(ctx.signal.aborted ? 'cancelled' : error.message || 'unsupported');
  }
}
