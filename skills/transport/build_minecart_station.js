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
  // Level prepared site: outbound is +u. Stop block at -1, launch rail at 0.
  for (let u = -1; u <= 4; u++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    for (let v = -1; v <= 2; v++) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true };
      // Hopper at u=3,v=0 feeds a chest below the track.
      place(u, -2, v, u === 3 && v === 0 ? 'chest' : 'cobblestone');
      place(u, -1, v, u === 3 && v === 0 ? 'hopper' : 'cobblestone');
    }
  }
  place(-1, 0, 0, 'cobblestone');
  place(0, 0, 0, 'powered_rail', undefined, '[shape=' + (dx ? 'east_west' : 'north_south') + ']');
  place(1, 0, 0, 'rail', undefined, '[shape=' + (dx ? 'east_west' : 'north_south') + ']');
  place(2, 0, 0, 'detector_rail', undefined, '[shape=' + (dx ? 'east_west' : 'north_south') + ']');
  place(3, 0, 0, 'powered_rail', undefined, '[shape=' + (dx ? 'east_west' : 'north_south') + ']');
  place(4, 0, 0, 'cobblestone');
  // Wall button strongly powers the stop block beside the launch rail.
  place(-1, 0, 1, 'stone_button', { north: 'east', south: 'west', east: 'south', west: 'north' }[dir]);
  // Open unloading alcove to the side with a second accessible storage chest.
  place(3, 0, 2, 'chest');
  place(3, 0, -1, 'oak_fence');
  place(3, 1, -1, 'lantern');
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