async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  let completed = 0;
  const point = v => v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  const cell = v => ({ x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z) });
  const bound = (v, d, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.trunc(v))) : d;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw { reason: 'cancelled' };
    const r = await ctx.act(op, args);
    if (ctx.signal.aborted) throw { reason: 'cancelled', receipt: r };
    if (!r || r.ok === false || r.status !== 'done') throw { reason: r?.code || 'action_failed', receipt: r || null };
    return r.evidence || {};
  };
  try {
    const ground = await act('mc.query', { what: 'ground' });
    const state = ctx.state() || {};
    if (!point(state.pos)) return { ok: false, reason: 'position_unknown' };
    const origin = cell(state.pos);
    if (Number.isInteger(p.x)) origin.x = p.x;
    if (Number.isInteger(p.z)) origin.z = p.z;
    if (Number.isInteger(p.y)) origin.y = p.y;
    else if (point(ground.ground?.pos)) origin.y = Math.floor(ground.ground.pos.y) + 1;
    else return { ok: false, reason: 'ground_unknown' };
    const size = bound(p.size, 5, 3, 5);
    await act('mc.goto', { x: origin.x, y: origin.y + 2, z: origin.z, r: 2 });
    await act('mc.fill_area', { ...origin, x2: origin.x + size - 1, y2: origin.y, z2: origin.z + size - 1, block: 'minecraft:redstone_lamp' });
    completed++;
    for (let z = 0; z < size; z++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      for (let x = 0; x < size; x++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled' };
        if (x !== 0 && z !== 0 && x !== size - 1 && z !== size - 1) continue;
        const q = { x: origin.x + x, y: origin.y + 1, z: origin.z + z };
        const corner = (x === 0 || x === size - 1) && (z === 0 || z === size - 1);
        // Dispensers remain empty; no explosives, inventory loading or activation.
        const block = corner ? 'minecraft:dispenser' : (x + z) % 2 ? 'minecraft:torch' : 'minecraft:purple_wool';
        await act('mc.goto', { x: q.x, y: q.y + 1, z: q.z, r: 2 });
        await act('mc.place', { ...q, block });
        completed++;
      }
    }
    return { ok: true, completed, origin, size, note: 'Decorative stage only: dispensers are empty and untriggered; lamps need an owner-supplied power source.' };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}
