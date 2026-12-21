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
    const stations = ['crafting_table', 'furnace', 'furnace', 'blast_furnace', 'smoker', 'anvil', 'stonecutter', 'grindstone', 'smithing_table', 'ender_chest'];
    for (let i = 0; i < stations.length; i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      place(i % 5, 0, Math.floor(i / 5) * 3, stations[i]);
    }
    place(0, 0, 1, 'oak_fence'); place(4, 0, 1, 'oak_fence');
    place(0, 1, 1, 'lantern'); place(4, 1, 1, 'lantern');
    const details = { stations, requires: 'Clear supported 5x5 pad; lanterns require supports beneath.' };
    for (const a of plan) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      await call('mc.goto', { x: a.x, y: a.y, z: a.z - 2, r: 2 });
      await call('mc.place', a);
      completed++;
    }
    return { ok: true, completed, origin: o, ...details };
  } catch (e) { return { ok: false, completed, reason: e.reason || 'action_error', cancelled: !!e.cancelled }; }
}
