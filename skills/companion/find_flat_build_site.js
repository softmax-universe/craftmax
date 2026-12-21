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
    await act('mc.query', { what: 'ground' });
    const pos = (ctx.state() || {}).pos;
    if (!point(pos)) return { ok: false, reason: 'position_unknown' };
    const origin = cell(pos), width = bound(p.width, 5, 1, 16), depth = bound(p.depth, 5, 1, 16);
    let best = null;
    // Inspect every requested footprint and expand its dry rectangle in each survey.
    for (const [dx, dz] of [[0, 0], [24, 0], [-24, 0], [0, 24], [0, -24]]) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      const map = await act('mc.query', { what: 'heightmap', center: { x: origin.x + dx, z: origin.z + dz }, radius: 12, pad_width: width, pad_depth: depth, prefer: 'dry', avoid_crafted: true });
      if (!map.origin || !Array.isArray(map.heights) || !Array.isArray(map.surfaces)) continue;
      const rows = map.heights.length;
      for (let z = 0; z < rows; z++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled' };
        const cols = map.heights[z].length;
        for (let x = 0; x < cols; x++) {
          if (ctx.signal.aborted) throw { reason: 'cancelled' };
          const y = map.heights[z][x];
          if (!Number.isInteger(y) || y <= -2048) continue;
          let minWidth = cols - x;
          for (let d = 1; z + d <= rows; d++) {
            if (ctx.signal.aborted) throw { reason: 'cancelled' };
            let w = 0;
            while (w < minWidth && map.heights[z + d - 1]?.[x + w] === y && map.surfaces[z + d - 1]?.[x + w] === 'N') {
              if (ctx.signal.aborted) throw { reason: 'cancelled' };
              w++;
            }
            minWidth = w;
            if (!w) break;
            if (w >= width && d >= depth && (!best || w * d > best.area)) best = { x: map.origin.x + x, y, z: map.origin.z + z, width: w, depth: d, area: w * d };
          }
        }
      }
      completed++;
    }
    if (!best) return { ok: false, reason: 'no_flat_dry_site', completed };
    await act('mc.goto', { x: best.x, y: best.y + 1, z: best.z, r: 1 });
    return { ok: true, completed, site: best, footprint: { width, depth } };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}
