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
    const ground = await act('mc.query', { what: 'ground' });
    const state = ctx.state() || {};
    if (!point(state.pos)) return { ok: false, reason: 'position_unknown' };
    const origin = cell(state.pos);
    if (Number.isInteger(p.x)) origin.x = p.x;
    if (Number.isInteger(p.z)) origin.z = p.z;
    if (Number.isInteger(p.y)) origin.y = p.y;
    else if (point(ground.ground?.pos)) origin.y = Math.floor(ground.ground.pos.y) + 1;
    else return { ok: false, reason: 'ground_unknown' };
    const width = bound(p.width, 4, 1, 5), height = bound(p.height, 4, 1, 5);
    const palette = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
    const material = p.material === 'concrete' ? 'concrete' : 'wool';
    const pixels = Array.isArray(p.pixels) ? p.pixels : null;
    if (pixels && (pixels.length !== height || pixels.some(row => !Array.isArray(row) || row.length !== width || row.some(v => !Number.isInteger(v) || v < 0 || v >= palette.length)))) return { ok: false, reason: 'pixel_dimensions_or_palette_invalid' };
    for (let row = 0; row < height; row++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      for (let col = 0; col < width; col++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled' };
        const q = { x: origin.x + col, y: origin.y + (p.orientation === 'flat' ? 0 : row), z: origin.z + (p.orientation === 'flat' ? row : 0) };
        const color = pixels ? pixels[row][col] : (row + col) % 2 === 0 ? 0 : 14;
        await act('mc.goto', { x: q.x, y: q.y + 1, z: q.z + (p.orientation === 'flat' ? 0 : 1), r: 2 });
        await act('mc.place', { ...q, block: 'minecraft:' + palette[color] + '_' + material });
        completed++;
      }
    }
    return { ok: true, completed, origin, width, height, orientation: p.orientation === 'flat' ? 'flat' : 'upright', row_order: 'bottom_to_top_or_positive_z' };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}
