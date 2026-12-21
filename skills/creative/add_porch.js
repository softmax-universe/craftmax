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
    const depth = int('depth', 2, 4, 2), half = int('half_width', 1, 2, 1);
    const deck = block('deck_block', 'minecraft:oak_planks'), roof = block('roof_block', 'minecraft:oak_slab');
    const post = block('post_block', 'minecraft:oak_log'), rail = block('rail_block', 'minecraft:oak_fence');
    const stairs = block('stairs_block', 'minecraft:oak_stairs');
    for (let out = 1; out <= depth; out++) {
      check();
      for (let u = -half; u <= half; u++) {
        check();
        await put(u, 0, out, deck);
      }
    }
    await put(0, -1, depth + 1, stairs);
    for (let dy = 1; dy <= 3; dy++) {
      check();
      for (const u of [-half, half]) {
        check();
        await put(u, dy, depth, post);
      }
    }
    for (let out = 1; out < depth; out++) {
      check();
      await put(-half, 1, out, rail);
      await put(half, 1, out, rail);
    }
    for (let out = 0; out <= depth + 1; out++) {
      check();
      for (let u = -half; u <= half; u++) {
        check();
        await put(u, 4, out, roof);
      }
    }
    return { ok: true, completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
