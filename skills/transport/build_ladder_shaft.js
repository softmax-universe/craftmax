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
  const target = integer('target_y', y - 4, -60, y - 1);
  const every = integer('torch_every', 4, 2, 8);
  if (target === null || every === null || y - target > 24) return { ok: false, reason: 'invalid_depth' };
  // Explicit 1x2 excavation at u=0,1. A separate backing column at u=-1 holds ladders.
  // Adapter visibility/claim/natural-resource guards remain authoritative for each slice.
  for (let h = 0; h >= target - y; h--) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    const a = at(0, h, 0), b = at(1, h, 0);
    plan.push({ op: 'mc.clear_area', args: { x: Math.min(a.x, b.x), y: a.y, z: Math.min(a.z, b.z), x2: Math.max(a.x, b.x), y2: a.y, z2: Math.max(a.z, b.z), floor_y: target - 1 } });
    // Backing is explicitly part of excavation, not an unobserved ground-floor assumption.
    const back = at(-1, h, 0);
    plan.push({ op: 'mc.clear_area', args: { ...back, x2: back.x, y2: back.y, z2: back.z, floor_y: target - 1 } });
    place(-1, h, 0, 'cobblestone');
    place(0, h, 0, 'ladder', dir);
    if ((-h) % every === 0) {
      // Wall torch faces outward, attached to a side backing block outside the shaft.
      const side = at(1, h, 1);
      plan.push({ op: 'mc.clear_area', args: { ...side, x2: side.x, y2: side.y, z2: side.z, floor_y: target - 1 } });
      place(1, h, 1, 'cobblestone');
      const face = { north: 'west', south: 'east', east: 'north', west: 'south' }[dir];
      place(1, h, 0, 'wall_torch', face);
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
    if (step.op === 'mc.clear_area') {
      const skipped = receipt.evidence && receipt.evidence.skipped;
      if (!Array.isArray(skipped) || skipped.some(cell => !cell || cell.code !== 'already_air')) {
        return { ok: false, reason: 'excavation_unverified', completed, receipt };
      }
    }
    completed++;
  }
  const next = start + completed;
  return { ok: next === plan.length, reason: next === plan.length ? 'completed' : 'batch_complete', completed, total_steps: plan.length,
    // Pass this exact parameter object to continue; success is never claimed for a partial build.
    resume: next < plan.length ? { ...p, x, y, z, dir, start_step: next } : null };

}
