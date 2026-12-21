async function run(ctx, params) {
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const p = params ?? {};
  const state = ctx.state();
  const pos = state?.pos || {};
  const ox = p.x ?? Math.floor(pos.x), gy = p.y ?? Math.floor(pos.y), oz = p.z ?? Math.floor(pos.z);
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!within(ox, -29999998, 29999991) ||
      !within(gy, -64, 317) ||
      !within(oz, -29999998, 29999991) ||
      (p.size !== undefined && ![5, 7, 9].includes(p.size)) ||
      (p.cover !== undefined && !['lily_pad', 'slab'].includes(p.cover))) return { ok: false, reason: 'invalid_params' };
  const plan = [];
  const walk = (x, z) => plan.push(['approach', 'mc.goto', { x, y: gy + 1, z, r: 2 }]);
  // Area work auto-approaches each cell. Never replace occupied terrain.
  const fill = (step, block, x, y, z, x2 = x, z2 = z) =>
    plan.push([step, 'mc.fill_area', { x, y, z, x2, y2: y, z2, block: 'minecraft:' + block, mode: 'replace_air' }]);
  const size = p.size ?? 9, mid = (size - 1) / 2;
  const cx = ox + mid, cz = oz + mid, east = ox + size, south = oz + size;
  walk(ox - 2, oz - 2);
  fill('north', 'farmland', ox, gy, oz, east - 1, cz - 1);
  fill('south', 'farmland', ox, gy, cz + 1, east - 1, south - 1);
  fill('west', 'farmland', ox, gy, cz, cx - 1);
  fill('east', 'farmland', cx + 1, gy, cz, east - 1);
  fill('water', 'water', cx, gy, cz);
  fill('cover', p.cover === 'slab' ? 'oak_slab' : 'lily_pad', cx, gy + 1, cz);
  // Support the raised fence and provide a walkable entrance at plot level.
  for (const z of [oz - 1, south]) fill('border', 'dirt', ox - 1, gy, z, east);
  for (const x of [ox - 1, east]) fill('border', 'dirt', x, gy, oz, x, south - 1);
  // Keep the posts out of the fence runs and the entrance clear.
  fill('north_fence', 'oak_fence', ox, gy + 1, oz - 1, east - 1);
  fill('south_west', 'oak_fence', ox, gy + 1, south, cx - 1);
  fill('south_east', 'oak_fence', cx + 1, gy + 1, south, east - 1);
  for (const x of [ox - 1, east]) {
    fill('side', 'oak_fence', x, gy + 1, oz, x, south - 1);
    for (const z of [oz - 1, south]) {
      fill('post', 'oak_log', x, gy + 1, z);
      fill('torch', 'torch', x, gy + 2, z);
    }
  }

  const ops = state?.capabilities?.ops;
  if (Array.isArray(ops) && plan.some(([, op]) => !ops.includes(op))) return { ok: false, reason: 'unsupported' };
  for (const [step, op, args] of plan) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, step };
    let r;
    try { r = await ctx.act(op, args); }
    catch { return { ok: false, cancelled: ctx.signal.aborted, reason: 'act_unavailable', step }; }
    if (ctx.signal.aborted) return { ok: false, cancelled: true, step };
    if (r?.status !== 'done' || r.ok === false) return { ok: false, reason: r?.code || 'act_failed', step };
    if (op === 'mc.goto') continue;
    const e = r.evidence;
    // A done receipt can consist entirely of skips. Only an identical block counts.
    const pending = new Set();
    for (let x = args.x; x <= args.x2; x++)
      for (let z = args.z; z <= args.z2; z++) pending.add([x, args.y, z].join(','));
    const confirm = pos => pos && pending.delete([pos.x, pos.y, pos.z].join(','));
    if (!Array.isArray(e?.changed) || !Array.isArray(e.skipped) || e.completed !== e.changed.length ||
        e.changed.some(c => c?.to !== args.block || !confirm(c.pos)))
      return { ok: false, reason: 'invalid_fill_receipt', step };
    for (const cell of e.skipped) {
      if (cell?.code !== 'already_placed' || !confirm(cell.pos))
        return { ok: false, reason: cell?.code || 'invalid_skip', step, pos: cell?.pos };
    }
    if (pending.size) return { ok: false, reason: 'incomplete_fill', step };
  }
  return { ok: true, steps: plan.length, size, water: { x: cx, y: gy, z: cz }, entrance: { x: cx, y: gy + 1, z: south } };
}
