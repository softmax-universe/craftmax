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
    const x = coord('x', 3), y = yCoord(-64, 316), z = coord('z', 0);
    const steps = [
      { x, y, z, block: 'minecraft:iron_block' },
      { x, y: y + 1, z, block: 'minecraft:iron_block' },
      { x: x - 1, y: y + 1, z, block: 'minecraft:iron_block' },
      { x: x + 1, y: y + 1, z, block: 'minecraft:iron_block' },
      { x, y: y + 2, z, block: 'minecraft:carved_pumpkin' },
    ];
    for (const q of steps) {
      await act('mc.place', q);
      completed++;
    }
    return { ok: true, summoned: true, completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
