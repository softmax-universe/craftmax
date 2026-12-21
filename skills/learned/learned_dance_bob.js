async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const style = p.style === 'dance' ? 'dance' : 'bob';
  const count = Math.max(1, Math.min(12, Math.trunc(Number(p.count ?? 3))));
  const amp = Math.max(1, Math.min(4, Math.trunc(Number(p.amplitude ?? 2))));
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const bx = Math.floor(pos.x), bz = Math.floor(pos.z);
  const gq = await ctx.act('mc.query', { what: 'ground' });
  if (failed(gq)) return { ok: false, reason: 'ground_query_failed', receipt: gq };
  const gev = gq.evidence || gq.data || {};
  const minSafeY = Number.isInteger(gev.ground_y) ? gev.ground_y + 1 : Math.floor(pos.y);
  const by = Math.max(minSafeY, Math.floor(pos.y));
  let cycles = 0;
  for (let i = 0; i < count; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, cycles };
    const legA = style === 'bob' ? { x: bx, y: by + amp, z: bz, r: 1 } : { x: bx + amp, y: by, z: bz, r: 1 };
    const legB = style === 'bob' ? { x: bx, y: by, z: bz, r: 1 } : { x: bx - amp, y: by, z: bz, r: 1 };
    const a = await ctx.act('mc.goto', legA);
    if (failed(a)) return { ok: false, reason: a?.code || 'leg_a_failed', cycles };
    if (ctx.signal.aborted) return { ok: false, cancelled: true, cycles };
    const b = await ctx.act('mc.goto', legB);
    if (failed(b)) return { ok: false, reason: b?.code || 'leg_b_failed', cycles };
    cycles++;
  }
  const ret = await ctx.act('mc.goto', { x: bx, y: by, z: bz, r: 1 });
  if (failed(ret)) return { ok: false, reason: ret?.code || 'return_failed', cycles };
  return { ok: true, style, cycles };
}
