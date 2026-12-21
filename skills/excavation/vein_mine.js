async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const target = solid(p.block, 'minecraft:coal_ore');
  const limit = Math.max(1, Math.min(32, Math.trunc(Number(p.max_blocks ?? 16))));
  let mined = 0;
  const visited = new Set();
  for (let round = 0; round < 6 && mined < limit; round++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, mined };
    const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
    if (failed(scan)) return { ok: false, reason: 'scan_failed', mined, receipt: scan };
    const raw = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
    const matches = raw
      .filter(b => (b?.name || b?.block) === target)
      .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z }))
      .filter(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z) && !visited.has(`${b.x},${b.y},${b.z}`));
    if (matches.length === 0) break;
    for (const cell of matches) {
      if (mined >= limit || ctx.signal.aborted) break;
      visited.add(`${cell.x},${cell.y},${cell.z}`);
      const mv = await ctx.act('mc.goto', { x: cell.x, y: cell.y, z: cell.z, r: 3 });
      if (failed(mv)) return { ok: mined > 0, reason: mv?.code || 'vein_approach_failed', mined };
      const d = await ctx.act('mc.dig', { x: cell.x, y: cell.y, z: cell.z, expectedBlock: target });
      if (failed(d)) return { ok: mined > 0, reason: d?.code || 'vein_dig_failed', mined };
      mined++;
    }
  }
  return { ok: true, block: target, mined };
}
