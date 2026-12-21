async function run(ctx, params) {
  // Explicit coordinates are mandatory. Observations are never action authority.
  const p = params || {};
  let completed = 0;
  const check = () => { if (ctx.signal.aborted) throw new Error('cancelled'); };
  const act = async (op, args) => {
    check();
    const r = await ctx.act(op, args);
    check();
    if (!r || r.ok === false || r.status !== 'done') throw new Error(r && r.code || 'action_failed');
    return r.evidence || {};
  };
  const int = (key, lo, hi, fallback) => {
    const v = p[key] === undefined ? fallback : p[key];
    if (!Number.isInteger(v) || v < lo || v > hi) throw new Error('invalid_' + key);
    return v;
  };
  const block = (key, fallback) => {
    const v = p[key] === undefined ? fallback : p[key];
    if (typeof v !== 'string' || v.length > 128 || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) ||
        /:(air|cave_air|void_air|water|lava)$/.test(v)) throw new Error('invalid_' + key);
    return v;
  };
  const place = async (x, y, z, material) => {
    await act('mc.place', { x, y, z, block: material });
    completed++;
  };
  try {
    check();
    // Also provides a read-only diagnostic for calls missing explicit anchors.
    await act('mc.query', { what: 'nearest_blocks' });
    const x = int('x', -29999900, 29999900), y = int('y', -2000, 2000), z = int('z', -29999900, 29999900);
    const width = int('width', 3, 8), depth = int('depth', 3, 8), height = int('height', 2, 8);
    const pillar = block('pillar_block', 'minecraft:oak_log'), beam = block('beam_block', 'minecraft:oak_log');
    for (let dy = 0; dy < height; dy++) {
      check();
      for (const corner of [[0, 0], [width - 1, 0], [0, depth - 1], [width - 1, depth - 1]]) {
        check();
        await place(x + corner[0], y + dy, z + corner[1], pillar);
      }
    }
    for (let dx = 1; dx < width - 1; dx++) {
      check();
      await place(x + dx, y + height - 1, z, beam);
      await place(x + dx, y + height - 1, z + depth - 1, beam);
    }
    for (let dz = 1; dz < depth - 1; dz++) {
      check();
      await place(x, y + height - 1, z + dz, beam);
      await place(x + width - 1, y + height - 1, z + dz, beam);
    }
    return { ok: true, completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
