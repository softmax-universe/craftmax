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
    const x = coord('x', 4), y = yCoord(-64, 314), z = coord('z', 0);
    const mat = block('block', 'minecraft:oak_fence');
    const walls = [
      { x: x - 2, y, z: z - 2, x2: x + 2, y2: y + 1, z2: z - 2 },
      { x: x - 2, y, z: z + 2, x2: x + 2, y2: y + 1, z2: z + 2 },
      { x: x - 2, y, z: z - 1, x2: x - 2, y2: y + 1, z2: z + 1 },
      { x: x + 2, y, z: z - 1, x2: x + 2, y2: y + 1, z2: z + 1 },
    ];
    for (const box of walls) {
      await act('mc.fill_area', { ...box, block: mat });
      completed++;
    }
    for (const corner of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      for (let dy = 2; dy <= 3; dy++) {
        await act('mc.place', { x: x + corner[0], y: y + dy, z: z + corner[1], block: mat });
        completed++;
      }
    }
    await act('mc.fill_area', { x: x - 2, y: y + 4, z: z - 2, x2: x + 2, y2: y + 4, z2: z + 2, block: mat });
    completed++;
    for (const q of [
      { x, y, z, block: 'minecraft:snow_block' },
      { x, y: y + 1, z, block: 'minecraft:snow_block' },
      { x, y: y + 2, z, block: 'minecraft:snow_block' },
      { x, y: y + 3, z, block: 'minecraft:carved_pumpkin' },
    ]) {
      await act('mc.place', q);
      completed++;
    }
    return { ok: true, summoned: true, roofed: true, completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
