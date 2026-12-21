async function run(ctx, params) {
  const p = params || {};
  let completed = 0;
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw {reason:"cancelled"};
    const receipt = await ctx.act(op, args);
    if (ctx.signal.aborted) throw {reason:"cancelled"};
    if (receipt?.status !== "done" || receipt.ok === false) throw {reason:receipt?.code || "action_failed"};
    const evidence = receipt.evidence || {};
    if (evidence.skipped?.some(s => (s.reason || s.code) !== "already_placed")) throw {reason:"partial_action"};
    completed++;
    return evidence;
  };
  try {
    const q = ctx.state()?.pos;
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z)) return {ok:false, reason:"position_unknown"};
    const x0 = Math.floor(q.x), z0 = Math.floor(q.z);
    const radius = p.radius ?? 2, depth = p.depth ?? 2;
    if (!Number.isInteger(radius) || radius < 1 || radius > 3 ||
        !Number.isInteger(depth) || depth < 1 || depth > 3) return {ok:false, reason:"dimensions_out_of_range"};
    // Sample the rim outside the circular footprint.
    const rim = radius+1, size = 2*rim+1;
    const map = await act("mc.query", {what:"heightmap", center:{x:x0,z:z0}, radius:rim});
    if (map.truncated || map.origin?.x !== x0-rim || map.origin?.z !== z0-rim ||
        map.heights?.length !== size || map.surfaces?.length !== size) throw {reason:"heightmap_incomplete"};
    const edge = [];
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (x !== 0 && z !== 0 && x !== size-1 && z !== size-1) continue;
        const y = map.heights[z]?.[x];
        if (map.surfaces[z]?.[x] !== "N" || !Number.isInteger(y)) throw {reason:"rim_unknown"};
        edge.push(y);
      }
    }
    edge.sort((a,b) => a-b);
    const target = edge[Math.floor(edge.length/2)];
    const plan = [];
    for (let dz = -radius; dz <= radius; dz++) {
      const span = Math.floor(Math.sqrt(radius*radius-dz*dz)), z = z0+dz;
      const deficits = [];
      for (let dx = -span; dx <= span; dx++) {
        const y = map.heights[rim+dz]?.[rim+dx], surface = map.surfaces[rim+dz]?.[rim+dx];
        if (!Number.isInteger(y) || !["N","C"].includes(surface)) throw {reason:"column_unknown"};
        if (target-y > depth) throw {reason:"deficit_too_deep"};
        if (y < target) deficits.push({x:x0+dx,y:y+1,z});
      }
      if (!deficits.length) continue;
      const x = x0-span, bottom = Math.min(...deficits.map(column => column.y));
      const section = await act("mc.query", {what:"voxel_projection",
        min:{x,y:bottom,z}, max:{x:x0+span,y:target,z}});
      if (section.truncated || !section.legend || section.side_view?.length !== target-bottom+1 ||
          section.side_view.some(row => typeof row !== "string" || row.length !== 2*span+1)) {
        throw {reason:"crater_volume_unknown"};
      }
      for (const column of deficits) {
        for (let y = column.y; y <= target; y++) {
          if (section.legend[section.side_view[target-y][column.x-x]] !== "air") {
            throw {reason:"deficit_not_empty"};
          }
        }
        plan.push(column);
      }
    }

    for (const {x,y,z} of plan) {
      if (y < target) await act("mc.fill_area", {x,y,z,x2:x,y2:target-1,z2:z,block:"minecraft:dirt"});
      await act("mc.fill_area", {x,y:target,z,x2:x,y2:target,z2:z,block:"minecraft:"+(p.surface || "grass_block")});
    }
    return {ok:true, completed};
  } catch (e) {
    return {ok:false, reason:e.reason || "execution_failed", completed, cancelled:ctx.signal.aborted};
  }
}
