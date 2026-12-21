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
    await act('mc.query', { what: 'owner' });
    const owner = (ctx.state() || {}).owner;
    if (!owner || owner.online !== true || !point(owner.pos)) return { ok: false, reason: 'owner_unknown' };
    const origin = cell(owner.pos);
    const radius = bound(p.radius, 12, 4, 32), rings = bound(p.rings, 2, 1, 3);
    const observations = [];
    for (let ring = 1; ring <= rings; ring++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      const r = Math.max(1, Math.floor(radius * ring / rings));
      for (const [dx, dz] of [[r, -r], [r, r], [-r, r], [-r, -r]]) {
        if (ctx.signal.aborted) throw { reason: 'cancelled' };
        await act('mc.query', { what: 'owner' });
        const live = (ctx.state() || {}).owner;
        if (!live || live.online !== true || !point(live.pos) || distance(origin, live.pos) > radius) return { ok: false, reason: 'owner_moved_or_missing', completed, observations };
        await act('mc.goto', { x: origin.x + dx, y: origin.y + 3, z: origin.z + dz, r: 1 });
        const blocks = await act('mc.query', { what: 'nearest_blocks' });
        const entities = await act('mc.query', { what: 'entities' });
        const state = ctx.state() || {};
        observations.push({ at: point(state.pos) ? cell(state.pos) : null,
          landmarks: (blocks.blocks || []).filter(b => /water|lava|bell|bed|door|log|stone|sand/.test(b.block || '')).slice(0, 24),
          villagers: (entities.entities || []).filter(e => e.kind === 'minecraft:villager').slice(0, 12),
          hazards: (state.perception?.hazards || []).slice(0, 12) });
        completed++;
      }
    }
    await act('mc.goto', { ...origin, r: 2 });
    return { ok: true, completed, observations, note: 'Observed samples only; villagers/bells may indicate a village, not a confirmed structure.' };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}