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
    const x = coord('x', 0), y = yCoord(-64, 316), z = coord('z', 0);
    const w = int('width', 4, 24, 8), d = int('depth', 4, 24, w);
    const mat = block('block', 'minecraft:stone');
    const x1 = x - Math.floor(w / 2), z1 = z - Math.floor(d / 2);
    const x2 = x1 + w - 1, z2 = z1 + d - 1;
    const walls = [
      { x: x1, y, z: z1, x2: x2, y2: y + 2, z2: z1 },
      { x: x1, y, z: z2, x2: x2, y2: y + 2, z2: z2 },
      { x: x1, y, z: z1 + 1, x2: x1, y2: y + 2, z2: z2 - 1 },
      { x: x2, y, z: z1 + 1, x2: x2, y2: y + 2, z2: z2 - 1 },
    ];
    for (const box of walls) {
      await act('mc.fill_area', { ...box, block: mat });
      completed++;
    }
    return { ok: true, height: 3, walls: completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), walls: completed };
  }
}
