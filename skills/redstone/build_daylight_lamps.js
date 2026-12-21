async function run(ctx, params) {
  const p = params == null ? {} : params;
  if (typeof p !== 'object' || Array.isArray(p)) return { ok: false, reason: 'invalid_params' };
  const pos = (ctx.state() || {}).pos;
  if (!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) return { ok: false, reason: 'position_unknown' };
  for (const key of Object.keys(p)) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    if (!['x', 'z'].includes(key) || !Number.isInteger(p[key]) || Math.abs(p[key]) > 29999980) {
      return { ok: false, reason: 'invalid_params' };
    }
  }
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const q = await ctx.act('mc.query', { what: 'ground' });
  if (!q || q.ok === false || q.status !== 'done') return { ok: false, reason: 'ground_query_failed' };
  const ground = q.evidence && q.evidence.ground && q.evidence.ground.pos && q.evidence.ground.pos.y;
  if (!Number.isInteger(ground) || ground < -63 || ground > 310) return { ok: false, reason: 'ground_unknown' };
  const x = p.x ?? Math.floor(pos.x) + 3;
  const z = p.z ?? Math.floor(pos.z) + 3;
  const y = ground + 1;
  if (Math.abs(x) > 29999980 || Math.abs(z) > 29999980) return { ok: false, reason: 'invalid_origin' };
  const jobs = [];
  const fill = (a, b, c, d, e, f, block) => jobs.push(['mc.fill_area', {
    x: x + a, y: y + b, z: z + c, x2: x + d, y2: y + e, z2: z + f, block: 'minecraft:' + block
  }]);
  const place = (a, b, c, block, properties) => jobs.push(['mc.place', {
    x: x + a, y: y + b, z: z + c, block: 'minecraft:' + block,
    state: 'minecraft:' + block + '[' + properties + ']'
  }]);
  // Detector has unobstructed sky above it and directly powers the lamp below.
  jobs.push(['mc.clear_area', { x: x - 1, y, z: z - 1, x2: x + 1, y2: y + 5, z2: z + 1, floor_y: ground }]);
  fill(-1, 0, -1, 1, 0, 1, 'stone_bricks');
  fill(0, 1, 0, 0, 2, 0, 'stone_bricks');
  place(0, 3, 0, 'redstone_lamp', 'lit=false');
  place(0, 4, 0, 'daylight_detector', 'inverted=true,power=0');
  let completed = 0;
  for (const [op, args] of jobs) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
    const r = await ctx.act(op, args);
    if (!r || r.ok === false || r.status !== 'done') return { ok: false, reason: 'build_stopped', completed, op, receipt: r || null };
    const skipped = r.evidence && r.evidence.skipped;
    if ((Array.isArray(skipped) && skipped.some(cell =>
      !['already_air', 'already_placed'].includes(cell.code))) ||
      (typeof skipped === 'number' && skipped > 0)) {
      return { ok: false, reason: 'cells_skipped', completed, receipt: r };
    }
    completed++;
  }
  if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
  return { ok: true, completed, origin: { x, y, z }, instructions: 'Keep the detector exposed to the sky. The inverted daylight detector powers the lamp at dusk; verify after a native daylight update.' };
}
