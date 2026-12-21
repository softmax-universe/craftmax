async function run(ctx, params) {
  const { max_sheep = 6, wool_item = 'minecraft:white_wool', collect_dropped = false } = params ?? {};
  const colors = 'white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ');
  if (!colors.some(c => wool_item === 'minecraft:' + c + '_wool') || typeof collect_dropped !== 'boolean' ||
      !Number.isInteger(max_sheep) || max_sheep < 1 || max_sheep > 12) return { ok: false, reason: 'invalid_params' };
  let sheep_seen = 0, stored = 0;
  const result = reason => ({ ok: !reason, reason, sheep_seen, sheared: 0, stored,
    shearing_supported: false, cancelled: ctx.signal.aborted });
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw new Error('cancelled');
    const r = await ctx.act(op, args);
    if (ctx.signal.aborted) throw new Error('cancelled');
    if (r?.status !== 'done' || r.ok === false) throw new Error(r?.code || 'act_failed');
    return r.evidence ?? {};
  };
  try {
    const { entities } = await act('mc.query', { what: 'entities' });
    sheep_seen = (entities ?? []).filter(e => e?.kind === 'minecraft:sheep' && e.pos).slice(0, max_sheep).length;
    // v0.1 has no entity shearing action. Block interaction cannot prove a shear.
    if (!collect_dropped) return result('shear_unsupported');
    const ops = ctx.state()?.capabilities?.ops;
    if (Array.isArray(ops) && (!ops.includes('mc.pickup') || !ops.includes('mc.store')))
      return result('unsupported');
    const { blocks } = await act('mc.query', { what: 'nearest_blocks' });
    const pos = ctx.state()?.pos;
    if (!pos) return result('missing_position');
    const distance = p => Math.hypot(p.x - pos.x, p.y - pos.y, p.z - pos.z);
    const chest = (blocks ?? []).filter(b => b?.pos && ['minecraft:chest', 'minecraft:barrel', 'minecraft:trapped_chest'].includes(b.block))
      .map(b => b.pos).sort((a, b) => distance(a) - distance(b))[0];
    if (!chest) return result('no_chest_visible');
    // Pickup has no item selector. Never turn a different drop into a wool withdrawal.
    const picked = await act('mc.pickup', {});
    if (picked.item !== wool_item || !Number.isInteger(picked.count) || picked.count <= 0)
      return result('matching_wool_not_collected');
    const { x, y, z } = chest;
    await act('mc.goto', { x, y, z, r: 3 });
    const moved = await act('mc.store', { x, y, z, item: wool_item, count: picked.count });
    if (moved.item !== wool_item || !Number.isInteger(moved.count) || moved.count <= 0 || moved.count > picked.count)
      return result('invalid_store_receipt');
    stored = moved.count;
    // Recovering loose wool is useful partial progress, not a completed shear.
    return result(stored === picked.count ? 'shear_unsupported' : 'partial_store');
  } catch (error) {
    return result(ctx.signal.aborted ? 'cancelled' : error.message || 'unsupported');
  }
}
