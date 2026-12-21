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
  const place = (u, h, v, block, face) => plan.push({ op: 'mc.place', args: { ...at(u, h, v), block: 'minecraft:' + block, ...(face ? { face } : {}) } });
  const length = integer('length', 6, 3, 32);
  const drop = integer('tower_drop', 4, 2, 24);
  if (length === null || drop === null || y - drop < -60) return { ok: false, reason: 'invalid_dimensions' };
  // y is the elevated deck cell; explicit drop reaches the caller's prepared end landings.
  // Build backing towers bottom-up before spanning the gap. Flying access may be needed.
  for (const u of [0, length - 1]) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let h = -drop; h <= 0; h++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      place(u, h, 3, 'cobblestone');
      place(u, h, 2, 'ladder', { north: 'west', south: 'east', east: 'north', west: 'south' }[dir]);
    }
    place(u, -drop - 1, 2, 'cobblestone');
  }
  for (let u = 0; u < length; u++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let v = -2; v <= 2; v++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      // End ladder emerges through the side opening, not through a slab.
      if ((u === 0 || u === length - 1) && v === 2) continue;
      place(u, 0, v, 'stone_slab', 'top');
      if (v === -2 || v === 2) place(u, 1, v, 'oak_fence');
    }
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
