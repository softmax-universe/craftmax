async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const maxSweeps = Math.max(1, Math.min(8, Math.trunc(Number(p.max_sweeps ?? 4))));
  let picked = 0;
  for (let i = 0; i < maxSweeps; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, picked };
    const eq = await ctx.act('mc.query', { what: 'entities' });
    const list = Array.isArray(eq?.evidence?.entities) ? eq.evidence.entities : [];
    const drops = list.filter(e => String(e?.type || e?.kind || '').toLowerCase().includes('item') && e?.pos);
    if (drops.length > 0) {
      const d = drops[0];
      await ctx.act('mc.goto', { x: Math.floor(d.pos.x), y: Math.floor(d.pos.y), z: Math.floor(d.pos.z), r: 2 });
    }
    const pk = await ctx.act('mc.pickup', {});
    if (failed(pk)) break;
    const n = Number(pk?.evidence?.count ?? pk?.evidence?.picked ?? 0);
    picked += n;
    if (drops.length === 0 && n === 0) break;
  }
  return { ok: true, picked };
}
