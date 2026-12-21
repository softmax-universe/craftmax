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
  for (let k=-1;k<=2;k++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    jobs.push(['mc.clear_area',{x:x+(-1),y,z:z+k,x2:x+5,y2:y+5,z2:z+k,floor_y:ground}]);
  }
  fill(-1,0,-1,5,0,2,'stone_bricks');
  fill(2,1,0,2,1,0,'stone_bricks');
  fill(3,1,0,4,2,1,'stone_bricks');
  place(4,3,0,'redstone_lamp','lit=false');
  // Bell is attached to the solid step directly powered by the final dust.
  place(3,2,-1,'bell','attachment=single_wall,facing=north,powered=false');
  // Exposed ascending dust has headroom at each step, no vertical wire fiction.
  place(1,1,0,'redstone_wire','power=0,west=side,east=up,north=none,south=none');
  place(2,2,0,'redstone_wire','power=0,west=side,east=up,north=none,south=none');
  place(3,3,0,'redstone_wire','power=0,west=side,east=side,north=none,south=none');
  place(0,1,0,'lever','face=floor,facing=east,powered=false');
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
  return { ok: true, completed, origin: { x, y, z }, instructions: 'Toggle the entrance lever to light the beacon and ring the bell on the rising redstone edge; switch off before ringing again. Keep the three-step dust path unobstructed. Confirm native redstone updates in-world.' };
}