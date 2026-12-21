async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const radius = Math.max(2, Math.min(16, Math.trunc(Number(p.radius ?? 8))));
  const maxPasses = Math.max(1, Math.min(8, Math.trunc(Number(p.max_passes ?? 3))));
  const treeBlocks = [
    'minecraft:oak_log', 'minecraft:birch_log', 'minecraft:spruce_log', 'minecraft:jungle_log',
    'minecraft:acacia_log', 'minecraft:dark_oak_log', 'minecraft:cherry_log', 'minecraft:mangrove_log',
    'minecraft:oak_leaves', 'minecraft:birch_leaves', 'minecraft:spruce_leaves', 'minecraft:jungle_leaves',
    'minecraft:acacia_leaves', 'minecraft:dark_oak_leaves', 'minecraft:cherry_leaves', 'minecraft:mangrove_leaves'
  ];
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const cx = Math.floor(pos.x), cz = Math.floor(pos.z);
  const gq = await ctx.act('mc.query', { what: 'ground' });
  if (failed(gq)) return { ok: false, reason: 'ground_query_failed', receipt: gq };
  const gev = gq.evidence || gq.data || {};
  const floorY = Number.isInteger(p.floor_y)
    ? p.floor_y
    : (Number.isInteger(gev.ground?.pos?.y) ? gev.ground.pos.y : Math.floor(pos.y) - 1);
  const minX = cx - radius, maxX = cx + radius, minZ = cz - radius, maxZ = cz + radius;
  const minY = floorY + 1, maxY = floorY + 18;
  let passes = 0;
  for (let pass = 0; pass < maxPasses; pass++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, passes };
    const res = await ctx.act('mc.clear_area', {
      x: minX, y: minY, z: minZ, x2: maxX, y2: maxY, z2: maxZ,
      blocks: treeBlocks, floor_y: floorY
    });
    if (failed(res)) return { ok: false, reason: res?.code || 'clear_trees_failed', passes, receipt: res };
    passes++;
    if (res?.evidence?.completed === 0) break;
    const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
    if (failed(scan)) break;
    const list = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
    const remaining = list.filter(b => {
      const bx = b?.x ?? b?.pos?.x, by = b?.y ?? b?.pos?.y, bz = b?.z ?? b?.pos?.z;
      return treeBlocks.includes(b?.name || b?.block) &&
        Number.isInteger(bx) && bx >= minX && bx <= maxX &&
        Number.isInteger(by) && by >= minY && by <= maxY &&
        Number.isInteger(bz) && bz >= minZ && bz <= maxZ;
    });
    if (remaining.length === 0) break;
  }
  return { ok: true, radius, floorY, passes };
}
