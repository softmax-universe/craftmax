async function run(ctx, params) {
  if (params !== undefined && (params === null || typeof params !== 'object' || Array.isArray(params)))
    return { ok: false, reason: 'invalid_params', completed: 0 };
  const p = params || {};
  let completed = 0;
  const check = () => { if (ctx.signal.aborted) throw new Error('cancelled'); };
  const act = async (op, args) => {
    check();
    const r = await ctx.act(op, args);
    check();
    if (!r || r.ok === false || r.status !== 'done') throw new Error((r && r.code) || 'action_failed');
    return r.evidence || {};
  };
  const coord = (key, offset) => {
    if (p[key] !== undefined) {
      if (!Number.isInteger(p[key]) || p[key] < -29999900 || p[key] > 29999900) throw new Error('invalid_' + key);
      return p[key];
    }
    const pos = ctx.state()?.pos;
    if (!pos || !Number.isFinite(pos[key])) throw new Error('missing_position');
    return Math.floor(pos[key]) + (offset || 0);
  };
  const yCoord = (lo, hi) => {
    const y = coord('y', 0);
    if (y < lo || y > hi) throw new Error('invalid_y');
    return y;
  };
  const int = (key, lo, hi, fallback) => {
    const v = p[key] === undefined ? fallback : p[key];
    if (!Number.isInteger(v) || v < lo || v > hi) throw new Error('invalid_' + key);
    return v;
  };
  const block = (key, fallback) => {
    const v = p[key] === undefined ? fallback : p[key];
    if (typeof v !== 'string' || v.length > 128 || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) ||
        /:(air|cave_air|void_air|water|lava|fire|bubble_column)$/.test(v)) throw new Error('invalid_' + key);
    return v;
  };
  try {
    const x = coord('x', 0), y = yCoord(-63, 315), z = coord('z', 0);
    const r = int('radius', 2, 16, 6);
    const x1 = x - r, x2 = x + r, z1 = z - r, z2 = z + r;
    // Tile into <=4x4x4 (64-cell) boxes so every radius 2..16 stays under AreaWork.DEFAULT_CELLS.
    for (let cx = x1; cx <= x2; cx += 4) {
      const ex = Math.min(x2, cx + 3);
      for (let cz = z1; cz <= z2; cz += 4) {
        const ez = Math.min(z2, cz + 3);
        await act('mc.clear_area', {
          x: cx, y, z: cz, x2: ex, y2: y + 3, z2: ez,
          floor_y: y - 1, blocks: ['minecraft:cobweb']
        });
        completed++;
      }
    }
    await act('mc.place', { x, y, z, block: 'minecraft:torch' });
    completed++;
    return { ok: true, cleared: true, lit: true, radius: r };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
