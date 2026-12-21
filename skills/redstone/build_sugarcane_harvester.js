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
  // Raised channel: source at west, hopper beneath its east end, chest north.
  for (let k=-3;k<=2;k++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    jobs.push(['mc.clear_area',{x:x+(-1),y,z:z+k,x2:x+4,y2:y+5,z2:z+k,floor_y:ground}]);
  }
  fill(-1,0,-1,2,0,-1,'stone_bricks');
  fill(-1,0,0,3,0,2,'stone_bricks');
  place(3,0,-3,'chest','facing=north,type=single,waterlogged=false');
  place(3,0,-2,'hopper','facing=north,enabled=true');
  fill(3,1,0,3,1,0,'stone_bricks');
  place(3,0,-1,'hopper','facing=north,enabled=true');
  fill(-1,1,-2,4,1,-2,'stone_bricks');
  fill(4,1,-1,4,2,0,'stone_bricks');
  fill(-1,1,-1,-1,1,0,'stone_bricks');
  fill(0,1,0,2,1,0,'sand');
  fill(0,1,2,2,2,2,'stone_bricks');
  fill(0,2,1,2,2,1,'stone_bricks');
  // Independent, contained hydration before planting; no fluid-tick race.
  for (let i=0;i<3;i++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    place(i,1,1,'stone_slab','type=bottom,waterlogged=true');
  }
  fill(-1,2,-2,4,5,-2,'glass');
  fill(-1,2,0,-1,5,1,'glass');
  fill(3,2,0,3,5,1,'glass');
  // Each observer looks north at the third cane block. Its rear output powers
  // dust on the solid block behind the piston, which strongly powers that block.
  for (let i=0;i<3;i++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    place(i,3,1,'piston','facing=north,extended=false');
    fill(i,3,2,i,3,2,'stone_bricks');
    place(i,4,1,'observer','facing=north,powered=false');
    place(i,4,2,'redstone_wire','power=0,north=side,south=side,east=side,west=side');
  }
  // Contained water is installed only after all channel walls and collection.
  place(0,1,-1,'water','level=0');
  for (let i=0;i<3;i++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    place(i,2,0,'sugar_cane','age=0');
  }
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
  return { ok: true, completed, origin: { x, y, z }, instructions: 'Allow native water and crop ticks. Observers detect third-block growth and pulse north-facing pistons. Water carries fallen cane east over the hopper into the chest; no minecart entity is required. Confirm collection and redstone behavior in-world.' };
}