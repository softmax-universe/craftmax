async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const liquid = p.liquid === 'water' ? 'minecraft:water' : 'minecraft:lava';
  const block = solid(p.block, 'minecraft:cobblestone');
  const maxCells = Math.max(1, Math.min(16, Math.trunc(Number(p.max_cells ?? 8))));
  const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
  if (failed(scan)) return { ok: false, reason: 'scan_failed', receipt: scan };
  const list = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
  const targets = list
    .filter(b => (b?.name || b?.block) === liquid)
    .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z }))
    .filter(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z))
    .slice(0, maxCells);
  let sealed = 0;
  for (const t of targets) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, sealed };
    const mv = await ctx.act('mc.goto', { x: t.x, y: t.y + 2, z: t.z, r: 3 });
    if (failed(mv)) return { ok: sealed > 0, reason: mv?.code || 'seal_goto_failed', sealed };
    const pl = await ctx.act('mc.place', { x: t.x, y: t.y, z: t.z, block });
    if (!failed(pl)) sealed++;
  }
  return { ok: true, liquid, sealed, found: targets.length };
}
