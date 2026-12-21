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
  const length = integer('length', 8, 2, 32);
  const width = integer('width', 3, 1, 5);
  const height = integer('height', 3, 2, 4);
  if (length === null || width === null || height === null) return { ok: false, reason: 'invalid_dimensions' };
  const allowed = ['minecraft:dirt', 'minecraft:snow', 'minecraft:snow_block', 'minecraft:oak_log', 'minecraft:spruce_log', 'minecraft:birch_log', 'minecraft:oak_leaves', 'minecraft:spruce_leaves', 'minecraft:birch_leaves'];
  let cleared = 0;
  for (let u = 0; u < length; u++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, cleared };
    const cell = at(u, 0, 0);
    const mv = await ctx.act('mc.goto', { ...cell, y: cell.y + 2, r: 3 });
    if (!mv || mv.ok === false || mv.status !== 'done') return { ok: false, reason: 'approach_failed', cleared, receipt: mv || null };
    if (ctx.signal.aborted) return { ok: false, cancelled: true, cleared };
    const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
    if (!scan || scan.ok === false || scan.status !== 'done' || !Array.isArray(scan.evidence?.blocks)) return { ok: false, reason: 'observation_unavailable', cleared };
    // Only observed cells are candidates. Unknown/occluded/truncated cells are never air.
    const candidates = scan.evidence.blocks.filter(row => {
      const b = row.pos;
      if (!b || ![b.x, b.y, b.z].every(Number.isInteger)) return false;
      const du = (b.x - x) * dx + (b.z - z) * dz;
      const dv = (b.x - x) * -dz + (b.z - z) * dx;
      return du === u && dv >= -Math.floor(width / 2) && dv < width - Math.floor(width / 2) && b.y >= y && b.y < y + height && allowed.includes(row.block);
    }).sort((a, b) => b.pos.y - a.pos.y);
    for (const row of candidates) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true, cleared };
      const receipt = await ctx.act('mc.dig', { ...row.pos, expectedBlock: row.block });
      if (!receipt || receipt.ok === false || receipt.status !== 'done') return { ok: false, reason: 'dig_failed', cleared, receipt: receipt || null };
      cleared++;
    }
  }
  return { ok: true, cleared, inspected_segments: length, reason: 'observed_allowlist_only' };
}
