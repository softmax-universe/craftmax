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
    const radius = bound(p.r, 6, 2, 8), rounds = bound(p.rounds, 6, 1, 12), lowHp = bound(p.low_hp, 6, 1, 19);
    const alert = async hp => {
      const text = 'Pip is low on health (' + hp + ' HP); guarding has stopped.';
      let notification = null;
      try { await act('mc.reply', { text }); } catch (e) {
        notification = { reason: e.reason || 'notification_failed', receipt: e.receipt || null };
      }
      return { ok: false, reason: 'low_hp', alert: text, hp, completed, notification, cancelled: ctx.signal.aborted };
    };
    const allow = ['minecraft:zombie', 'minecraft:skeleton', 'minecraft:spider'];
    for (let i = 0; i < rounds; i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      await act('mc.query', { what: 'owner' });
      let state = ctx.state() || {};
      if (Number.isFinite(state.hp) && state.hp <= lowHp) return await alert(state.hp);
      if (!state.owner || state.owner.online !== true || !point(state.owner.pos) || !point(state.pos)) return { ok: false, reason: 'owner_or_position_unknown', completed };
      await act('mc.follow', { dist: Math.min(radius, 4), seconds: 1 });
      const seen = await act('mc.query', { what: 'entities' });
      state = ctx.state() || {};
      if (!state.owner || state.owner.online !== true || !point(state.owner.pos) || !point(state.pos)) return { ok: false, reason: 'owner_or_position_unknown', completed };
      if (Number.isFinite(state.hp) && state.hp <= lowHp) return await alert(state.hp);
      // mc.attack selects by kind, so refuse ambiguous same-kind groups or named mobs.
      const list = seen.entities || [];
      const foe = list.find(e => allow.includes(e.kind) && !e.name && point(e.pos) && distance(e.pos, state.owner.pos) <= radius && distance(e.pos, state.pos) <= 3 && distance(state.pos, state.owner.pos) <= radius && list.filter(other => other.kind === e.kind).length === 1);
      if (foe) await act('mc.attack', { mob: foe.kind, kill: false });
      completed++;
    }
    return { ok: true, completed, guarded: true };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}