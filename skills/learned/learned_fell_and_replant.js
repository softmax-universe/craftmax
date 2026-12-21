async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const maxLogs = Math.max(1, Math.min(32, Math.trunc(Number(p.max_logs ?? 16))));
  const replant = p.replant !== false;
  const saplingFor = {
    'minecraft:oak_log': 'minecraft:oak_sapling', 'minecraft:birch_log': 'minecraft:birch_sapling',
    'minecraft:spruce_log': 'minecraft:spruce_sapling', 'minecraft:jungle_log': 'minecraft:jungle_sapling',
    'minecraft:acacia_log': 'minecraft:acacia_sapling', 'minecraft:dark_oak_log': 'minecraft:dark_oak_sapling',
    'minecraft:cherry_log': 'minecraft:cherry_sapling'
  };
  const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
  if (failed(scan)) return { ok: false, reason: 'scan_failed', receipt: scan };
  const blocks = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
  const logs = blocks
    .filter(b => saplingFor[b?.name || b?.block])
    .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z, name: b.name || b.block }))
    .filter(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z));
  if (logs.length === 0) return { ok: true, felled: 0, replanted: false, note: 'no_visible_logs' };
  logs.sort((a, b) => b.y - a.y);
  const stump = logs[logs.length - 1];
  let felled = 0;
  for (const log of logs.slice(0, maxLogs)) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, felled };
    const mv = await ctx.act('mc.goto', { x: log.x, y: log.y, z: log.z, r: 3 });
    if (failed(mv)) return { ok: felled > 0, reason: mv?.code || 'approach_log_failed', felled };
    const d = await ctx.act('mc.dig', { x: log.x, y: log.y, z: log.z, expectedBlock: log.name });
    if (failed(d)) return { ok: felled > 0, reason: d?.code || 'dig_log_failed', felled };
    felled++;
  }
  let replanted = false;
  if (replant && felled > 0 && !ctx.signal.aborted) {
    const sap = saplingFor[stump.name];
    const pl = await ctx.act('mc.place', { x: stump.x, y: stump.y, z: stump.z, block: sap });
    replanted = !failed(pl);
  }
  return { ok: true, felled, replanted, stump };
}
