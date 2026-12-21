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
  if (p.save_corners !== undefined && typeof p.save_corners !== 'boolean') return { ok: false, reason: 'invalid_corners' };
  // 4x5 frame in the v/h plane. Build only: ignition/travel is an explicit player action.
  // Bunker exterior u=-2..2, v=-2..3; two-block entrance at u=-2, v=0.
  for (let u = -2; u <= 2; u++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let v = -2; v <= 3; v++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      place(u, -1, v, 'cobblestone');
    }
  }
  for (let h = 0; h < 5; h++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let v = -1; v <= 2; v++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      const edge = v === -1 || v === 2 || h === 0 || h === 4;
      const corner = (v === -1 || v === 2) && (h === 0 || h === 4);
      if (edge) place(0, h, v, corner && p.save_corners !== false ? 'cobblestone' : 'obsidian');
    }
  }
  for (let h = 0; h <= 5; h++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let u = -2; u <= 2; u++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      for (let v = -2; v <= 3; v++) {
        if (ctx.signal.aborted) return { ok: false, cancelled: true };
        if (h !== 5 && u !== -2 && u !== 2 && v !== -2 && v !== 3) continue;
        if (u === -2 && v === 0 && (h === 0 || h === 1)) continue;
        place(u, h, v, 'cobblestone');
      }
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
