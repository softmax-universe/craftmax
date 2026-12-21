async function run(ctx, params) {
  const p = params || {};
  let completed = 0;
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw {reason: "cancelled"};
    const receipt = await ctx.act(op, args);
    if (ctx.signal.aborted) throw {reason: "cancelled"};
    if (receipt?.status !== "done" || receipt.ok === false) throw {reason: receipt?.code || "action_failed"};
    const evidence = receipt.evidence || {};
    const allowedSkips = op === "mc.clear_area" ? ["already_air", "filtered"] : ["already_placed"];
    if (evidence.skipped?.some(s => !allowedSkips.includes(s.reason || s.code))) {
      throw {reason: "partial_action"};
    }
    completed++;
    return evidence;
  };
  const water = "minecraft:water";
  // Voxel projections expose block IDs, without fluid state or solidity.
  // Only accept floor IDs known to be solid and incapable of waterlogging.
  const floorBlocks = new Set(["minecraft:stone", "minecraft:dirt", "minecraft:gravel",
    "minecraft:sand", "minecraft:red_sand", "minecraft:clay", "minecraft:deepslate",
    "minecraft:sandstone", "minecraft:red_sandstone", "minecraft:grass_block",
    "minecraft:cobblestone", "minecraft:stone_bricks"]);
  try {
    const q = ctx.state()?.pos;
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z)) return {ok:false, reason:"position_unknown"};
    const x0 = Math.floor(q.x), z0 = Math.floor(q.z);
    const width = p.width ?? 4, depth = p.depth ?? 2;
    if (!Number.isInteger(width) || width < 3 || width > 5 ||
        !Number.isInteger(depth) || depth < 1 || depth > 3) return {ok:false, reason:"dimensions_out_of_range"};
    const radius = Math.ceil((width - 1) / 2), offset = Math.floor((width - 1) / 2);
    const map = await act("mc.query", {what:"heightmap", center:{x:x0+offset, z:z0+offset}, radius});
    if (map.truncated || !map.origin) throw {reason:"water_unknown"};
    const top = map.heights?.[z0-map.origin.z]?.[x0-map.origin.x];
    if (!Number.isInteger(top)) throw {reason:"water_unknown"};
    const low = top - depth;
    const readRow = async (x, x2, z, bottom) => {
      const section = await act("mc.query", {what:"voxel_projection", min:{x,y:bottom,z}, max:{x:x2,y:top,z}});
      if (section.truncated || !section.legend || section.side_view?.length !== top-bottom+1 ||
          section.side_view.some(row => typeof row !== "string" || row.length !== x2-x+1)) {
        throw {reason:"water_volume_unknown"};
      }
      return section.side_view.map(row => Array.from(row, glyph => section.legend[glyph]));
    };

    const perimeter = [], interior = [];
    // A one-block-thick section keeps every cell visible in side_view.
    for (let j = 0; j < width; j++) {
      const z = z0+j, row = await readRow(x0, x0+width-1, z, low);
      for (let i = 0; i < width; i++) {
        const x = x0+i, rz = z-map.origin.z, cx = x-map.origin.x;
        if (map.surfaces?.[rz]?.[cx] !== "W" || map.heights?.[rz]?.[cx] !== top) {
          throw {reason:"uneven_or_unknown_water"};
        }
        let layers = 0;
        while (layers < row.length && row[layers][i] === water) layers++;
        if (layers > depth) throw {reason:"water_too_deep"};
        if (!layers || !floorBlocks.has(row[layers][i])) throw {reason:"pure_water_or_floor_unconfirmed"};
        const column = {x,y:top-layers+1,z,x2:x,y2:top,z2:z};
        const edge = i === 0 || j === 0 || i === width-1 || j === width-1;
        (edge ? perimeter : interior).push(column);
      }
    }

    // The published target has no replacement mode, so clear each proved perimeter water
    // column and wall it immediately. fill_area is air-only: if water flows back into the gap
    // the fill is skipped as occupied and the skill fails closed (partial_action).
    for (const column of perimeter) {
      await act("mc.clear_area", {...column, blocks:[water]});
      await act("mc.fill_area", {...column, block:"minecraft:"+(p.barrier || "sand")});
    }
    for (const column of interior) {
      await act("mc.clear_area", {...column, blocks:[water]});
    }
    for (let j = 1; j < width-1; j++) {
      const z = z0+j, columns = interior.filter(column => column.z === z);
      const row = await readRow(x0+1, x0+width-2, z, Math.min(...columns.map(column => column.y)));
      for (let i = 0; i < columns.length; i++) {
        for (let y = columns[i].y; y <= top; y++) {
          if (row[top-y][i] !== "air") throw {reason:"interior_not_dry"};
        }
      }
    }
    return {ok:true, completed};
  } catch (e) {
    return {ok:false, reason:e.reason || "execution_failed", completed, cancelled:ctx.signal.aborted};
  }
}
