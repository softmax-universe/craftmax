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
    const leg = bound(p.leg, 4, 1, 6), lag = bound(p.max_lag, 8, 2, 12), budget = bound(p.max_steps, 12, 1, 20);
    await act('mc.query', { what: 'owner' });
    if (!point(p)) return { ok: false, reason: 'target_required' };
    const target = cell(p);
    let paused = 0;
    for (let i = 0; i < budget; i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      await act('mc.query', { what: 'owner' });
      const state = ctx.state() || {}, owner = state.owner;
      if (!owner || owner.online !== true || !point(owner.pos) || !point(state.pos)) return { ok: false, reason: 'owner_or_position_unknown', completed };
      if (distance(state.pos, owner.pos) > lag) {
        // Follow is a bounded yield towards the owner, never another forward leg.
        await act('mc.follow', { dist: 2, seconds: 1 });
        paused++;
        continue;
      }
      if (distance(state.pos, target) <= 2 && distance(owner.pos, target) <= 3) return { ok: true, completed, paused, target };
      if (distance(state.pos, target) <= 2) {
        await act('mc.follow', { dist: 2, seconds: 1 });
        paused++;
        continue;
      }
      const delta = distance(state.pos, target), scale = Math.min(1, leg / delta);
      const next = { x: Math.round(state.pos.x + (target.x - state.pos.x) * scale), y: Math.round(state.pos.y + (target.y - state.pos.y) * scale), z: Math.round(state.pos.z + (target.z - state.pos.z) * scale) };
      if (distance(next, owner.pos) > lag) {
        await act('mc.follow', { dist: 2, seconds: 1 });
        paused++;
        continue;
      }
      const path = await act('mc.query', { what: 'can_reach', from: cell(owner.pos), to: next, mode: 'walk', max_steps: 64 });
      if (path.reachable !== true) return { ok: false, reason: 'owner_route_unverified', completed, paused };
      await act('mc.goto', { ...next, r: 1 });
      completed++;
    }
    return { ok: false, reason: 'escort_budget_exhausted', completed, paused, target };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}
