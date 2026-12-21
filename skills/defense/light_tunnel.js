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
    const x = coord('x', 0), y = yCoord(-64, 319), z = coord('z', 0);
    const dirs = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
    const dir = p.dir === undefined ? 'north' : p.dir;
    if (typeof dir !== 'string' || !Object.hasOwn(dirs, dir)) throw new Error('invalid_dir');
    const d = dirs[dir];
    const length = int('length', 1, 32, 8), spacing = int('spacing', 1, 8, 4);
    const mat = block('block', 'minecraft:torch');
    // Right-hand perpendicular vector for facing [dx, dz] is [-dz, dx].
    const rx = -d[1], rz = d[0];
    for (let i = 0; i < length; i += spacing) {
      await act('mc.place', { x: x + d[0] * i + rx, y, z: z + d[1] * i + rz, block: mat, face: 'side' });
      completed++;
    }
    return { ok: true, placed: completed, dir, spacing };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), placed: completed };
  }
}
