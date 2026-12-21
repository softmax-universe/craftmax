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
  if (!Number.isInteger(ground) || ground < -63 || ground > 288) return { ok: false, reason: 'ground_unknown' };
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
  // A 2x2 central chute, 22-block dry fall, four raised dark platforms.
  // Slice every clear/fill under the default 96-cell area cap.
  for (let h=0;h<24;h+=6) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    jobs.push(['mc.clear_area',{x:x-1,y:y+h,z:z-1,x2:x+2,y2:y+h+5,z2:z+2,floor_y:ground}]);
  }
  for (let k=-5;k<=6;k++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    jobs.push(['mc.clear_area',{x:x-5,y:y+24,z:z+k,x2:x+6,y2:y+30,z2:z+k,floor_y:ground}]);
  }
  fill(-2,0,-3,3,0,3,'stone_bricks');
  // Collection chest receives two hopper columns, each draining south.
  place(0,1,2,'chest','facing=south,type=single,waterlogged=false');
  place(1,1,2,'chest','facing=south,type=single,waterlogged=false');
  place(0,1,1,'hopper','facing=south,enabled=true');
  place(1,1,1,'hopper','facing=south,enabled=true');
  place(0,1,0,'hopper','facing=south,enabled=true');
  place(1,1,0,'hopper','facing=south,enabled=true');
  // Bottom slabs above hoppers kill drops without a water cushion.
  for (let i=0;i<2;i++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    place(i,2,0,'stone_slab','type=bottom,waterlogged=false');
    place(i,2,1,'stone_slab','type=bottom,waterlogged=false');
  }
  fill(-1,1,-1,2,23,-1,'stone_bricks');
  fill(-1,1,2,-1,23,2,'stone_bricks');
  fill(2,1,2,2,23,2,'stone_bricks');
  fill(-1,1,0,-1,23,1,'stone_bricks');
  fill(2,1,0,2,23,1,'stone_bricks');
  fill(0,3,2,1,23,2,'stone_bricks');
  // Channel floors do not bridge the central opening.
  fill(-4,24,-4,-1,24,5,'stone_bricks');
  fill(2,24,-4,5,24,5,'stone_bricks');
  fill(0,24,-4,1,24,-1,'stone_bricks');
  fill(0,24,2,1,24,5,'stone_bricks');
  fill(-5,24,-5,6,28,-5,'stone_bricks');
  fill(-5,24,6,6,28,6,'stone_bricks');
  fill(-5,24,-4,-5,28,5,'stone_bricks');
  fill(6,24,-4,6,28,5,'stone_bricks');
  fill(-4,25,-4,-1,25,-1,'stone_bricks');
  fill(2,25,-4,5,25,-1,'stone_bricks');
  fill(-4,25,2,-1,25,5,'stone_bricks');
  fill(2,25,2,5,25,5,'stone_bricks');
  // Roof has slabs above to prevent exterior spawning.
  fill(-5,29,-5,6,29,0,'stone_bricks');
  fill(-5,29,1,6,29,6,'stone_bricks');
  fill(-5,30,-5,6,30,0,'stone_slab');
  fill(-5,30,1,6,30,6,'stone_slab');
  // Open gates stop water at the mouth but let mobs fall into the dry chute.
  for (let i=0;i<2;i++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    place(0,25,i,'oak_fence_gate','facing=east,open=true,powered=false,in_wall=false');
    place(1,25,i,'oak_fence_gate','facing=east,open=true,powered=false,in_wall=false');
  }
  // Water sources are four cells from the chute.
  for (let i=0;i<2;i++) {
    if (ctx.signal.aborted) return {ok:false,cancelled:true};
    place(-4,25,i,'water','level=0');
    place(5,25,i,'water','level=0');
    place(i,25,-4,'water','level=0');
    place(i,25,5,'water','level=0');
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
  return { ok: true, completed, origin: { x, y, z }, instructions: 'Elevated dark room with four water channels and a dry central drop. Keep the roof dark and collection access lit. Mobs must wander off raised platforms into the channels. Use an AFK position at least 24 and within 128 blocks from spawning platforms. Native spawning, mob caps, water flow and hopper collection require in-world verification; this is not a guaranteed spawn rate.' };
}