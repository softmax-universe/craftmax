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
    const x = coord('x', 0), y = yCoord(-62, 318), z = coord('z', 0);
    const w = int('width', 4, 24, 8), d = int('depth', 4, 24, w);
    const bridge = block('bridge_block', 'minecraft:stone');
    const x1 = x - Math.floor(w / 2), z1 = z - Math.floor(d / 2);
    const x2 = x1 + w - 1, z2 = z1 + d - 1;
    const gapX = x1 + Math.floor(w / 2);
    const trenches = [
      { x: x1, y: y - 2, z: z1, x2: x2, y2: y - 1, z2: z1 },
      { x: x1, y: y - 2, z: z2, x2: x2, y2: y - 1, z2: z2 },
      { x: x1, y: y - 2, z: z1 + 1, x2: x1, y2: y - 1, z2: z2 - 1 },
      { x: x2, y: y - 2, z: z1 + 1, x2: x2, y2: y - 1, z2: z2 - 1 },
    ];
    for (const box of trenches) {
      await act('mc.clear_area', { ...box, floor_y: y - 3 });
      completed++;
    }
    // Single crossing over the south moat trench at surface height y - 1.
    await act('mc.fill_area', { x: gapX, y: y - 1, z: z2, x2: gapX, y2: y - 1, z2: z2, block: bridge });
    completed++;
    return { ok: true, done: completed, bridge_x: gapX, bridge_z: z2 };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), done: completed };
  }
}
