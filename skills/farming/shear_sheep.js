async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const int = (v, d, lo, hi) => { const n = Math.trunc(Number(v ?? d)); return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : d)); };
  const maxSheep = int(p.max_sheep, 6, 1, 12);
  const wool = typeof p.wool_item === 'string' && /^minecraft:[a-z_]+_wool$/.test(p.wool_item) ? p.wool_item : 'minecraft:white_wool';
  const pos = (ctx.state() || {}).pos || { x: 0, y: 64, z: 0 };
  const eq = await ctx.act('mc.query', { what: 'entities' });
  if (failed(eq)) return { ok: false, reason: 'entities_query_failed', receipt: eq };
  const list = Array.isArray(eq?.evidence?.entities) ? eq.evidence.entities : [];
  const sheep = list
    .filter(e => e?.pos && /sheep/.test(String(e.type || e.name || '').toLowerCase()) && !e.sheared)
    .sort((a, b) => Math.abs(a.pos.x - pos.x) + Math.abs(a.pos.z - pos.z) - (Math.abs(b.pos.x - pos.x) + Math.abs(b.pos.z - pos.z)))
    .slice(0, maxSheep);
  let sheared = 0, note = null;
  for (const s of sheep) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, sheared };
    const t = { x: Math.floor(s.pos.x), y: Math.floor(s.pos.y), z: Math.floor(s.pos.z) };
    const mv = await ctx.act('mc.goto', { x: t.x, y: t.y, z: t.z, r: 2 });
    if (failed(mv)) { note = mv?.code || 'approach_sheep_failed'; break; }
    // No dedicated shear op exists; use the stationary interact capability and trust only its receipt.
    const sh = await ctx.act('mc.interact', { x: t.x, y: t.y, z: t.z });
    if (failed(sh)) { note = sh?.code || 'shear_unsupported'; break; }
    sheared++;
  }
  let stored = 0;
  if (!ctx.signal.aborted) {
    const pk = await ctx.act('mc.pickup', {});
    const picked = failed(pk) ? 0 : Number(pk?.evidence?.count) || 0;
    if (picked > 0 || sheep.length === 0 || sheared > 0) {
      const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
      const blocks = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
      const chest = blocks
        .filter(b => /^minecraft:(chest|trapped_chest|barrel)$/.test(b?.name || b?.block || ''))
        .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z }))
        .find(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z));
      if (chest && picked > 0) {
        const mv = await ctx.act('mc.goto', { x: chest.x, y: chest.y, z: chest.z, r: 3 });
        if (!failed(mv)) {
          const s = await ctx.act('mc.store', { x: chest.x, y: chest.y, z: chest.z, item: wool, count: picked });
          if (!failed(s)) stored = Number(s?.evidence?.count) || picked;
          else note = note || s?.code || 'store_failed';
        }
      } else if (!chest) note = note || 'no_chest_visible';
    }
  }
  return { ok: true, sheep_seen: sheep.length, sheared, stored, note };
}
