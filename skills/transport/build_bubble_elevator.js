async function run(ctx, params) {
  const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
  const pos = (ctx.state() || {}).pos;
  if (!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) return { ok: false, reason: 'position_unknown' };
  const integer = (key, fallback, min, max) => {
    const n = p[key] === undefined ? fallback : p[key];
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const x = integer('x', Math.floor(pos.x), -29999900, 29999900);
  const y = integer('y', Math.floor(pos.y), -60, 280);
  const z = integer('z', Math.floor(pos.z), -29999900, 29999900);
  const dirs = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const dir = p.dir === undefined ? 'north' : p.dir;
  if (x === null || y === null || z === null || !dirs[dir]) return { ok: false, reason: 'invalid_origin' };
  const [dx, dz] = dirs[dir];
  const at = (u, h, v) => ({ x: x + dx * u - dz * v, y: y + h, z: z + dz * u + dx * v });
  const plan = [];
  const place = (u, h, v, block, face, state) => plan.push({ op: 'mc.place', args: { ...at(u, h, v), block: 'minecraft:' + block, ...(face ? { face } : {}), ...(state ? { state } : {}) } });
  const height = integer('height', 4, 3, 24);
  const wall = p.wall === undefined ? 'glass' : p.wall;
  if (height === null || !['glass', 'stone'].includes(wall)) return { ok: false, reason: 'invalid_dimensions' };
  // Two isolated source-water lanes: up at v=0, down at v=2. Gate entries face -u.
  // Water block placement requires creative/block-placement support; refusal stops the build.
  for (let v = -1; v <= 3; v++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let u = -1; u <= 1; u++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      place(u, 0, v, u === 0 && v === 0 ? 'soul_sand' : u === 0 && v === 2 ? 'magma_block' : wall);
    }
  }
  for (let h = 1; h <= height; h++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let v = -1; v <= 3; v++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      for (let u = -1; u <= 1; u++) {
        if (ctx.signal.aborted) return { ok: false, cancelled: true };
        if (u === 0 && (v === 0 || v === 2)) continue;
        // Stacked closed gates retain water and can be opened by the player.
        const doorway = u === -1 && (v === 0 || v === 2) && (h <= 2 || h >= height - 1);
        place(u, h, v, doorway ? 'oak_fence_gate' : wall, doorway ? dir : undefined);
      }
    }
  }
  // Explicit source-fluid bubble states: Paper placement disables neighbour physics.
  // Requires creative/block-placement support, just like direct water placement.
  for (let h = 1; h <= height; h++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    place(0, h, 0, 'bubble_column', undefined, '[drag=false]');
    place(0, h, 2, 'bubble_column', undefined, '[drag=true]');
  }
  const start = integer('start_step', 0, 0, 8192);
  const budget = integer('max_steps', 24, 1, 24);
  if (start === null || budget === null || start > plan.length) return { ok: false, reason: 'invalid_cursor' };
  if (start > 0 && !['x', 'y', 'z'].every(k => Number.isInteger(p[k]))) return { ok: false, reason: 'resume_requires_origin' };
  let completed = 0;
  for (const step of plan.slice(start, start + budget)) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
    // Navigation is only an approach request, never permission to place/dig.
    const a = step.args;
    const move = await ctx.act('mc.goto', { x: a.x, y: a.y + 2, z: a.z, r: 3 });
    if (!move || move.ok === false || move.status !== 'done') return { ok: false, reason: 'approach_failed', completed, receipt: move || null };
    if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
    const receipt = await ctx.act(step.op, a);
    if (!receipt || receipt.ok === false || receipt.status !== 'done') return { ok: false, reason: 'action_failed', completed, receipt: receipt || null };
    completed++;
  }
  const next = start + completed;
  return { ok: next === plan.length, reason: next === plan.length ? 'completed' : 'batch_complete', completed, total_steps: plan.length,
    // Pass this exact parameter object to continue; success is never claimed for a partial build.
    resume: next < plan.length ? { ...p, x, y, z, dir, start_step: next } : null };

}
