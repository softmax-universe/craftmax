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
    const workstation = ['lectern', 'composter', 'barrel', 'smithing_table', 'blast_furnace', 'smoker', 'cartography_table', 'fletching_table'].includes(p.workstation) ? p.workstation : 'lectern';
    const bedSlots = [], workstationSlots = [];
    for (let i = 0; i < n; i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      const x = i * 4;
      // Supported floor and roof, side/back walls; fronts remain operable only by players.
      for (let dx = 0; dx < 4; dx++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
        for (let z = 0; z < 5; z++) {
          if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
          place(x + dx, 0, z, 'stone_bricks'); place(x + dx, 4, z, 'stone_bricks');
          if (dx === 0 || dx === 3 || z === 4) {
            for (let y = 1; y <= 3; y++) {
              if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
              place(x + dx, y, z, 'stone_bricks');
            }
          }
        }
      }
      place(x + 1, 1, 1, workstation);
      // Two-high vertical trapdoor barrier + lintel; no villager transport or curing implied.
      for (let dx = 1; dx <= 2; dx++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
        place(x + dx, 3, 0, 'stone_bricks');
        place(x + dx, 1, 0, 'oak_trapdoor', '[facing=north,open=true,half=bottom]');
        place(x + dx, 2, 0, 'oak_trapdoor', '[facing=north,open=true,half=bottom]');
      }
      place(x + 2, 1, 1, 'lantern');
      place(x + 2, 1, 2, 'red_bed', '[facing=south,part=foot]');
      place(x + 2, 1, 3, 'red_bed', '[facing=south,part=head]');
      bedSlots.push({x:o.x+x+2,y:o.y+1,z:o.z+2,head_z:o.z+3});
      workstationSlots.push({x:o.x+x+1,y:o.y+1,z:o.z+1});
    }
    const details = { stalls: n, bedSlots, workstationSlots, requires: 'Clear level supported pad, no entities inside construction bounds. Beds installed; villagers not transported. Keep trapdoor barriers vertical.' };
    for (const a of plan) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      await call('mc.goto', { x: a.x, y: a.y, z: a.z - 2, r: 2 });
      await call('mc.place', a);
      completed++;
    }
    return { ok: true, completed, origin: o, ...details };
  } catch (e) { return { ok: false, completed, reason: e.reason || 'action_error', cancelled: !!e.cancelled }; }
}
