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
    const x = coord('x', 4), y = yCoord(-64, 315), z = coord('z', 0);
    const w = int('width', 3, 12, 5);
    const mat = block('block', 'minecraft:stone');
    const x1 = x - Math.floor(w / 2), z1 = z - Math.floor(w / 2);
    const x2 = x1 + w - 1, z2 = z1 + w - 1;
    // Build floor and roof in <=96-cell strips so every width 3..12 respects AreaWork.DEFAULT_CELLS.
    const fillSlab = async (sy) => {
      for (let dz = z1; dz <= z2; dz += 6) {
        const ez = Math.min(z2, dz + 5);
        await act('mc.fill_area', { x: x1, y: sy, z: dz, x2: x2, y2: sy, z2: ez, block: mat });
        completed++;
      }
    };
    await fillSlab(y);
    const walls = [
      { x: x1, y: y + 1, z: z1, x2: x2, y2: y + 2, z2: z1 },
      { x: x1, y: y + 1, z: z1 + 1, x2: x1, y2: y + 2, z2: z2 - 1 },
      { x: x2, y: y + 1, z: z1 + 1, x2: x2, y2: y + 2, z2: z2 - 1 },
    ];
    if (x > x1) walls.push({ x: x1, y: y + 1, z: z2, x2: x - 1, y2: y + 2, z2: z2 });
    if (x < x2) walls.push({ x: x + 1, y: y + 1, z: z2, x2: x2, y2: y + 2, z2: z2 });
    for (const box of walls) {
      await act('mc.fill_area', { ...box, block: mat });
      completed++;
    }
    await fillSlab(y + 3);
    await act('mc.place', { x, y: y + 1, z, block: 'minecraft:chest' });
    completed++;
    return { ok: true, center: { x, y, z }, width: w };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
