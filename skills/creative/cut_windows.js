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
    const dirs = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
    const dir = dirs[p.facing];
    if (!dir) throw new Error('invalid_facing');
    const at = (u, dy, out) => ({ x: x + dir[1] * u + dir[0] * out, y: y + dy, z: z - dir[0] * u + dir[1] * out });
    const put = async (u, dy, out, material) => {
      const c = at(u, dy, out);
      await place(c.x, c.y, c.z, material);
    };
    const length = int('length', 3, 12), spacing = int('spacing', 3, 5, 3);
    const wall = block('wall_block'), glass = block('glass_block', 'minecraft:glass_pane');
    const sill = block('sill_block', 'minecraft:oak_slab'), shutter = block('shutter_block', 'minecraft:oak_trapdoor');
    // Y is eye-level window bottom; preserve a wall pier at either end.
    for (let u = 1; u < length - 1; u += spacing) {
      check();
      for (let dy = 0; dy < 2; dy++) {
        check();
        const c = at(u, dy, 0);
        await act('mc.dig', { ...c, expectedBlock: wall });
        completed++;
        await put(u, dy, 0, glass);
      }
      await put(u, -1, 1, sill);
      await put(u - 1, 0, 1, shutter);
      await put(u + 1, 0, 1, shutter);
    }
    return { ok: true, completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
