async function run(ctx, params) {
  // Raised cactus disposal: no excavation below observed ground, no exposed lava.
  const p = params == null ? {} : params;
  if (typeof p !== 'object' || Array.isArray(p)) return { ok: false, reason: 'invalid_params' };
  const pos = (ctx.state() || {}).pos;
  if (!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) {
    return { ok: false, reason: 'position_unknown' };
  }
  for (const key of Object.keys(p)) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    if (!['x', 'z'].includes(key) || !Number.isInteger(p[key]) || Math.abs(p[key]) > 29999990) {
      return { ok: false, reason: 'invalid_params' };
    }
  }
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const q = await ctx.act('mc.query', { what: 'ground' });
  if (!q || q.ok === false || q.status !== 'done') return { ok: false, reason: 'ground_query_failed' };
  const ground = q.evidence && q.evidence.ground && q.evidence.ground.pos && q.evidence.ground.pos.y;
  if (!Number.isInteger(ground) || ground < -63 || ground > 310) {
    return { ok: false, reason: 'ground_unknown' };
  }
  const x = p.x ?? Math.floor(pos.x) + 3;
  const z = p.z ?? Math.floor(pos.z) + 3;
  const y = ground + 1;
  if (Math.abs(x) > 29999990 || Math.abs(z) > 29999990) return { ok: false, reason: 'invalid_origin' };
  const jobs = [];
  const fill = (a, b, c, d, e, f, block) => jobs.push(['mc.fill_area', {
    x: x + a, y: y + b, z: z + c, x2: x + d, y2: y + e, z2: z + f, block: 'minecraft:' + block
  }]);
  // Floor, raised sand pedestal and cactus; every horizontal neighbour of the
  // cactus remains air. The solid lid is one block above its top.
  for (let k=-4;k<=2;k++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    jobs.push(['mc.clear_area',{x:x-2,y,z:z+k,x2:x+2,y2:y+4,z2:z+k,floor_y:ground}]);
  }
  fill(-2, 0, -4, 2, 0, 2, 'stone_bricks');
  fill(0, 1, 0, 0, 1, 0, 'sand');
  fill(-2, 1, -2, 2, 3, -2, 'stone_bricks');
  fill(-2, 1, 2, 2, 3, 2, 'stone_bricks');
  fill(-2, 1, -1, -2, 3, 1, 'stone_bricks');
  fill(2, 1, -1, 2, 3, 1, 'stone_bricks');
  jobs.push(['mc.place', { x, y: y + 2, z, block: 'minecraft:cactus' }]);
  // Four lid strips leave a single covered disposal opening.
  fill(-1, 3, -1, -1, 3, 1, 'stone_bricks');
  fill(1, 3, -1, 1, 3, 1, 'stone_bricks');
  fill(0, 3, -1, 0, 3, -1, 'stone_bricks');
  fill(0, 3, 1, 0, 3, 1, 'stone_bricks');
  jobs.push(['mc.place', { x, y: y + 3, z, block: 'minecraft:oak_trapdoor', face: 'north' }]);
  // Full-block approach steps reach the lid without opening a side of the pit.
  fill(-1, 1, -4, 1, 1, -4, 'stone_bricks');
  fill(-1, 1, -3, 1, 2, -3, 'stone_bricks');
  let completed = 0;
  for (const [op, args] of jobs) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
    const r = await ctx.act(op, args);
    if (!r || r.ok === false || r.status !== 'done') {
      return { ok: false, reason: 'build_stopped', completed, op, receipt: r || null };
    }
    const skipped = r.evidence && r.evidence.skipped;
    if ((Array.isArray(skipped) && skipped.some(cell =>
      !['already_air', 'already_placed'].includes(cell.code))) ||
      (typeof skipped === 'number' && skipped > 0)) {
      return { ok: false, reason: 'cells_skipped', completed, receipt: r };
    }
    completed++;
  }
  if (ctx.signal.aborted) return { ok: false, cancelled: true, completed };
  return { ok: true, completed, opening: { x, y: y + 3, z },
    instructions: 'Open the wooden trapdoor manually and drop unwanted items onto the cactus. Close it afterwards. Disposal is irreversible.' };
}
