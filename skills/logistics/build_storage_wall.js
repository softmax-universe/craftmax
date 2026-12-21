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
    const rows = integer(p.rows, 1, 1, 4), cols = integer(p.cols, 1, 1, 8);
    const labelSlots = [];
    for (let row = 0; row < rows; row++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      for (let col = 0; col < cols; col++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
        const x = col * 3, y = row * 2;
        // One-block spacing prevents neighboring pairs from merging.
        place(x, y, 0, 'chest', '[facing=north,type=right]');
        place(x + 1, y, 0, 'chest', '[facing=north,type=left]');
        // A transparent shelf supports the next tier without blocking lids.
        place(x, y + 1, 0, 'glass'); place(x + 1, y + 1, 0, 'glass');
        place(x + 2, y, 0, 'oak_planks');
        labelSlots.push({ x: o.x + x + 2, y: o.y + y, z: o.z - 1 });
      }
    }
    place(0, 0, -2, 'oak_fence'); place(0, 1, -2, 'lantern');
    place(cols * 3 - 1, 0, -2, 'oak_fence'); place(cols * 3 - 1, 1, -2, 'lantern');
    const details = { rows, cols, doubleChests: rows * cols, labelSlots, requires: 'Clear level supported pad; label slots accept signs or item frames on separator fronts.' };
    for (const a of plan) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      await call('mc.goto', { x: a.x, y: a.y, z: a.z - 2, r: 2 });
      await call('mc.place', a);
      completed++;
    }
    return { ok: true, completed, origin: o, ...details };
  } catch (e) { return { ok: false, completed, reason: e.reason || 'action_error', cancelled: !!e.cancelled }; }
}
