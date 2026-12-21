async function run(ctx, params) {
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const p = params ?? {};
  const state = ctx.state();
  const pos = state?.pos || {};
  const ox = p.x ?? Math.floor(pos.x), gy = p.y ?? Math.floor(pos.y), oz = p.z ?? Math.floor(pos.z);
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!within(ox, -29999999, 29999976) ||
      !within(gy, -64, 318) ||
      !within(oz, -29999999, 29999976) ||
      (p.length !== undefined && !within(p.length, 3, 24)) ||
      (p.axis !== undefined && !['x', 'z'].includes(p.axis)) ||
      (p.crop !== undefined && !['sugar_cane', 'bamboo'].includes(p.crop))) return { ok: false, reason: 'invalid_params' };
  const plan = [];
  const walk = (x, z) => plan.push(['approach', 'mc.goto', { x, y: gy + 1, z, r: 2 }]);
  // Area work auto-approaches each cell. Never replace occupied terrain.
  const fill = (step, block, x, y, z, x2 = x, z2 = z) =>
    plan.push([step, 'mc.fill_area', { x, y, z, x2, y2: y, z2, block: 'minecraft:' + block, mode: 'replace_air' }]);
  const length = p.length ?? 8, crop = p.crop ?? 'sugar_cane';
  const lane = crop === 'bamboo' ? 'dirt' : 'sand';
  const row = (block, start, end, side, y) => {
    if (p.axis === 'z') fill(block, block, ox + side, y, oz + start, ox + side, oz + end);
    else fill(block, block, ox + start, y, oz + side, ox + end);
  };
  walk(ox - 1, oz - 1);
  for (const side of [-1, 1]) row(lane, 0, length - 1, side, gy);
  for (const end of [-1, length]) row(lane, end, end, 0, gy);
  row('water', 0, length - 1, 0, gy);
  for (const side of [-1, 1]) row(crop, 0, length - 1, side, gy + 1);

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
  return { ok: true, steps: plan.length, length, crop, crop_cells: length * 2 };
}
