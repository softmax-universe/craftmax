async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const target = typeof p.block === 'string' && p.block.includes(':') ? p.block : 'minecraft:coal_ore';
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
      await ctx.act('mc.goto', { x: cell.x, y: cell.y, z: cell.z, r: 3 });
      const d = await ctx.act('mc.dig', { x: cell.x, y: cell.y, z: cell.z, expectedBlock: target });
      if (!failed(d)) mined++;
    }
  }
  return { ok: true, block: target, mined };
}
