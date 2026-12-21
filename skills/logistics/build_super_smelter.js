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
    const n = integer(p.n, 1, 1, 8);
    place(-1, 0, 0, 'chest', '[facing=north,type=single]');
    for (let i = 0; i < n; i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      const x = i * 2;
      if (i > 0) place(x - 1, 0, 0, 'hopper', '[facing=west]');
      // Bottom chain flows west. Top input and rear fuel hoppers feed each furnace.
      place(x, 0, 0, 'hopper', '[facing=west]');
      place(x, 1, 0, 'furnace', '[facing=north]');
      place(x, 2, 0, 'hopper', '[facing=down]');
      place(x, 3, 0, 'chest', '[facing=north,type=single]');
      place(x, 1, 1, 'hopper', '[facing=north]');
      place(x, 2, 1, 'chest', '[facing=south,type=single]');
    }
    const details = { furnaces: n, collection: {x:o.x-1,y:o.y,z:o.z}, requires: 'Clear supported pad. Input chests on top, fuel chests behind; fill each independently. Explicit block-state placement capability required.' };
    for (const a of plan) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      await call('mc.goto', { x: a.x, y: a.y, z: a.z - 2, r: 2 });
      await call('mc.place', a);
      completed++;
    }
    return { ok: true, completed, origin: o, ...details };
  } catch (e) { return { ok: false, completed, reason: e.reason || 'action_error', cancelled: !!e.cancelled }; }
}
