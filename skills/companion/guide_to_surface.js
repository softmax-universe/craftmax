async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  let completed = 0;
  const point = v => v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  const cell = v => ({ x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z) });
  const bound = (v, d, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.trunc(v))) : d;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw { reason: 'cancelled' };
    const r = await ctx.act(op, args);
    if (ctx.signal.aborted) throw { reason: 'cancelled', receipt: r };
    if (!r || r.ok === false || r.status !== 'done') throw { reason: r?.code || 'action_failed', receipt: r || null };
    return r.evidence || {};
  };
  try {
    const steps = bound(p.steps, 8, 1, 8);
    const dirs = { east: [1, 0], west: [-1, 0], north: [0, -1], south: [0, 1] };
    const [dx, dz] = dirs[p.dir] || dirs.east;
    const air = b => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(b);
    const diggable = b => ['minecraft:stone', 'minecraft:dirt', 'minecraft:grass_block', 'minecraft:deepslate', 'minecraft:granite', 'minecraft:andesite', 'minecraft:diorite', 'minecraft:tuff'].includes(b);
    // Positive air observations are available through blocks, not nearest_blocks.
    const inspect = async q => {
      const min = { x: q.x - 1, y: q.y - 1, z: q.z - 1 };
      const max = { x: q.x + 1, y: q.y + 2, z: q.z + 1 };
      const evidence = await act('mc.query', { what: 'blocks', min, max });
      if (!Array.isArray(evidence.palette) || !Array.isArray(evidence.cells) ||
          !Array.isArray(evidence.dims) || evidence.dims.join(',') !== '3,4,3' || evidence.cells.length !== 36) return () => undefined;
      return cell => {
        const x = cell.x - min.x, y = cell.y - min.y, z = cell.z - min.z;
        if (x < 0 || x > 2 || y < 0 || y > 3 || z < 0 || z > 2) return undefined;
        return evidence.palette[evidence.cells[y * 9 + z * 3 + x]];
      };
    };
    for (let i = 0; i < steps; i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled' };
      const survey = await act('mc.query', { what: 'nearest_blocks' });
      const state = ctx.state() || {};
      if (state.perception?.sky === true) return { ok: true, completed, surface: point(state.pos) ? cell(state.pos) : null };
      if (!point(state.pos)) return { ok: false, reason: 'position_unknown', completed };
      const from = cell(state.pos), next = { x: from.x + dx, y: from.y + 1, z: from.z + dz };
      const at = await inspect(next);
      const support = at({ ...next, y: next.y - 1 });
      if (!diggable(support)) return { ok: false, reason: 'safe_stair_support_unknown', completed };
      // Top-down inspection prevents opening a known fluid/falling-block pocket.
      for (const y of [next.y + 1, next.y]) {
        if (ctx.signal.aborted) throw { reason: 'cancelled' };
        const q = { ...next, y }, block = at(q);
        if (air(block)) continue;
        if (!diggable(block)) return { ok: false, reason: 'unsafe_or_unknown_ceiling', completed };
        for (const [ox, oy, oz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
          if (ctx.signal.aborted) throw { reason: 'cancelled' };
          const neighbor = at({ x: q.x + ox, y: q.y + oy, z: q.z + oz });
          if (!air(neighbor) && !diggable(neighbor)) return { ok: false, reason: 'overhead_or_side_unknown_or_fluid', completed };
        }
      }
      for (const y of [next.y + 1, next.y]) {
        if (ctx.signal.aborted) throw { reason: 'cancelled' };
        // Fresh query before each mutation, including after the first dig.
        const atFresh = await inspect(next);
        const q = { ...next, y };
        const get = (x, yy, z) => atFresh({ x, y: yy, z });
        const block = get(q.x, q.y, q.z);
        if (air(block)) continue;
        if (!diggable(block)) return { ok: false, reason: 'ceiling_changed', completed };
        for (const [ox, oy, oz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
          if (ctx.signal.aborted) throw { reason: 'cancelled' };
          const b = get(q.x + ox, q.y + oy, q.z + oz);
          if (!air(b) && !diggable(b)) return { ok: false, reason: 'unsafe_fresh_neighbor', completed };
        }
        await act('mc.dig', { ...q, expectedBlock: block });
      }
      await act('mc.goto', { ...next, r: 1 });
      completed++;
    }
    return (ctx.state() || {}).perception?.sky === true ? { ok: true, completed } : { ok: false, reason: 'surface_not_found', completed };
  } catch (e) {
    return { ok: false, reason: e.reason || 'execution_failed', cancelled: ctx.signal.aborted, completed, receipt: e.receipt || null };
  }
}