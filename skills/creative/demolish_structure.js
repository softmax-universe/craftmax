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
    const nb = await act('mc.query', { what: 'nearest_blocks' });
    const x = int('x', -29999900, 29999900), y = int('y', -2000, 2000), z = int('z', -29999900, 29999900);
    const width = int('width', 1, 8), height = int('height', 1, 8), depth = int('depth', 1, 8);
    if (width * height * depth > 64) throw new Error('volume_too_large');
    const floor = int('floor_y', -2001, 2000);
    if (y <= floor) throw new Error('bounds_cross_protected_floor');
    if (!Array.isArray(p.blocks) || p.blocks.length < 1 || p.blocks.length > 8) throw new Error('invalid_blocks');
    const allowed = [];
    for (const material of p.blocks) {
      check();
      // Deliberately conservative crafted palette: no dirt, ores, logs, stone or terrain.
      if (typeof material !== 'string' || !/^minecraft:(?:[a-z_]+_planks|[a-z_]+_bricks|bricks|glass|[a-z_]+_stained_glass|[a-z_]+_concrete|[a-z_]+_terracotta|[a-z_]+_slab|[a-z_]+_stairs|[a-z_]+_fence)$/.test(material))
        throw new Error('not_crafted_material');
      allowed.push(material);
    }
    const known = new Map();
    if (Array.isArray(nb.blocks)) {
      for (const b of nb.blocks) {
        const bx = b?.pos?.x ?? b?.x, by = b?.pos?.y ?? b?.y, bz = b?.pos?.z ?? b?.z;
        const name = b?.block ?? b?.name;
        if (Number.isInteger(bx) && Number.isInteger(by) && Number.isInteger(bz) &&
            typeof name === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(name)) {
          known.set(bx + ',' + by + ',' + bz, name);
        }
      }
    }
    let voxelSupported = true;
    const readCell = async (cx, cy, cz) => {
      check();
      const key = cx + ',' + cy + ',' + cz;
      if (known.has(key)) return known.get(key);
      if (voxelSupported) {
        const r = await ctx.act('mc.query', { what: 'voxel_projection', min: { x: cx, y: cy, z: cz }, max: { x: cx, y: cy, z: cz } });
        check();
        const e = r?.evidence;
        if (r && r.ok !== false && r.status === 'done' && e?.truncated === false &&
            Array.isArray(e.top_view) && e.top_view.length === 1 &&
            typeof e.top_view[0] === 'string' && e.top_view[0].length === 1) {
          const name = e.legend?.[e.top_view[0]];
          const mat = name === 'air' ? 'minecraft:air' :
            (typeof name === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(name) ? name : null);
          if (mat) { known.set(key, mat); return mat; }
          throw new Error('unknown_cell');
        }
        if (r?.code === 'unsupported' || r?.code === 'invalid_args') voxelSupported = false;
        else throw new Error(r?.code || 'unknown_cell');
      }
      throw new Error('unknown_cell');
    };
    const cells = [];
    for (let dy = 0; dy < height; dy++) {
      for (let dz = 0; dz < depth; dz++) {
        for (let dx = 0; dx < width; dx++) {
          const cx = x + dx, cy = y + dy, cz = z + dz;
          cells.push({ x: cx, y: cy, z: cz, block: await readCell(cx, cy, cz) });
        }
      }
    }
    const air = material => /:(air|cave_air|void_air)$/.test(material);
    // Snapshot order is Y ascending. Reverse it for strictly top-down removal.
    for (let i = cells.length - 1; i >= 0; i--) {
      check();
      const cell = cells[i];
      if (cell.y <= floor || !allowed.includes(cell.block)) continue;
      await act('mc.dig', { x: cell.x, y: cell.y, z: cell.z, expectedBlock: cell.block });
      completed++;
    }
    return { ok: true, completed };
  } catch (e) {
    return { ok: false, cancelled: ctx.signal.aborted, reason: String(e.message), completed };
  }
}
