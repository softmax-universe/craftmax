async function run(ctx, params) {
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const p = params ?? {};
  const state = ctx.state();
  const pos = state?.pos || {};
  const ox = p.x ?? Math.floor(pos.x), gy = p.y ?? Math.floor(pos.y), oz = p.z ?? Math.floor(pos.z);
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!within(ox, -29999999, 29999990) ||
      !within(gy, -64, 318) ||
      !within(oz, -29999999, 29999978) ||
      (p.beds !== undefined && !within(p.beds, 1, 4)) ||
      (p.length !== undefined && !within(p.length, 3, 9)) ||
      (p.frame_block !== undefined && !['minecraft:nether_bricks', 'minecraft:red_nether_bricks', 'minecraft:blackstone', 'minecraft:stone_bricks'].includes(p.frame_block))) return { ok: false, reason: 'invalid_params' };
  const plan = [];
  const walk = (x, z) => plan.push(['approach', 'mc.goto', { x, y: gy + 1, z, r: 2 }]);
  // Area work auto-approaches each cell. Never replace occupied terrain.
  const fill = (step, block, x, y, z, x2 = x, z2 = z) =>
    plan.push([step, 'mc.fill_area', { x, y, z, x2, y2: y, z2, block: 'minecraft:' + block, mode: 'replace_air' }]);
  const beds = p.beds ?? 2, length = p.length ?? 5;
  const frame = (p.frame_block ?? 'minecraft:nether_bricks').slice(10);
  for (let b = 0; b < beds; b++) {
    const z = oz + b * 6, end = ox + length + 1;
    walk(ox - 1, z - 1);
    // A one-layer hollow box would include its entire floor.
    for (const edge of [z, z + 4]) fill('end', frame, ox, gy, edge, end);
    for (const x of [ox, end]) fill('side', frame, x, gy, z + 1, x, z + 3);
    fill('soil', 'soul_sand', ox + 1, gy, z + 1, end - 1, z + 3);
    fill('wart', 'nether_wart', ox + 1, gy + 1, z + 1, end - 1, z + 3);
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
  return { ok: true, steps: plan.length, beds, bed_cells: length * 3, wart_cells: beds * length * 3, walkway_rows: beds - 1 };
}
