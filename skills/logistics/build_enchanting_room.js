async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  let completed = 0;
  const call = async (op, args) => {
    if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
    const r = await ctx.act(op, args);
    if (!r || r.ok === false || r.status !== 'done') throw { reason: r?.code || 'unconfirmed_receipt', receipt: r || null };
    return r.evidence || {};
  };
  const integer = (v, d, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  try {
    const g = await call('mc.query', { what: 'ground' });
    const pos = ctx.state()?.pos;
    const o = p.origin || (pos && g.ground?.pos ? { x: Math.floor(pos.x) + 2, y: g.ground.pos.y + 1, z: Math.floor(pos.z) } : null);
    if (!o || ![o.x, o.y, o.z].every(Number.isInteger)) return { ok: false, reason: 'origin_required' };
    const plan = [];
    const place = (x, y, z, block, state) => plan.push({ x: o.x + x, y: o.y + y, z: o.z + z, block: 'minecraft:' + block, ...(state ? {state} : {}) });
    // 5-wide back and two 5-deep arms, all at radius two. Corners counted once.
    place(0, 0, 0, 'enchanting_table');
    for (let x = -2; x <= 2; x++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      place(x, 0, 2, 'bookshelf');
    }
    for (let z = -2; z <= 1; z++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      place(-2, 0, z, 'bookshelf'); place(2, 0, z, 'bookshelf');
    }
    // Two upper shelves over the back corners give exactly fifteen, entrance stays open.
    place(-2, 1, 2, 'bookshelf'); place(2, 1, 2, 'bookshelf');
    const details = { bookshelves: 15, gapMustRemainAir: true, entrance: 'north', requires: 'Clear level supported 5x5 pad; no carpet or torches in the enchanting gap.' };
    for (const a of plan) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      await call('mc.goto', { x: a.x, y: a.y, z: a.z - 2, r: 2 });
      await call('mc.place', a);
      completed++;
    }
    return { ok: true, completed, origin: o, ...details };
  } catch (e) { return { ok: false, completed, reason: e.reason || 'action_error', cancelled: !!e.cancelled }; }
}
