async function run(ctx, params) {
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const p = params ?? {};
  const state = ctx.state();
  const pos = state?.pos || {};
  const ox = p.x ?? Math.floor(pos.x), gy = p.y ?? Math.floor(pos.y), oz = p.z ?? Math.floor(pos.z);
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!within(ox, -29999999, 29999981) ||
      !within(gy, -64, 318) ||
      !within(oz, -29999999, 29999981) ||
      (p.rows !== undefined && !within(p.rows, 1, 4)) ||
      (p.cols !== undefined && !within(p.cols, 1, 4)) ||
      (p.spacing !== undefined && !within(p.spacing, 3, 6)) ||
      (p.wood !== undefined && !['oak', 'birch', 'spruce', 'jungle', 'acacia', 'dark_oak', 'cherry'].includes(p.wood))) return { ok: false, reason: 'invalid_params' };
  const plan = [];
  const walk = (x, z) => plan.push(['approach', 'mc.goto', { x, y: gy + 1, z, r: 2 }]);
  // Area work auto-approaches each cell. Never replace occupied terrain.
  const fill = (step, block, x, y, z, x2 = x, z2 = z) =>
    plan.push([step, 'mc.fill_area', { x, y, z, x2, y2: y, z2, block: 'minecraft:' + block, mode: 'replace_air' }]);
  const rows = p.rows ?? 3, cols = p.cols ?? 3, spacing = p.spacing ?? 4;
  const wood = p.wood ?? 'oak', width = wood === 'dark_oak' ? 2 : 1;
  let planted = 0, torches = 0;
  walk(ox - 1, oz - 1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = ox + c * spacing, z = oz + r * spacing;
      // Dark oak needs a 2x2 group to grow.
      fill('pad', 'dirt', x, gy, z, x + width - 1, z + width - 1);
      fill('saplings', wood + '_sapling', x, gy + 1, z, x + width - 1, z + width - 1);
      planted += width * width;
      if (r + 1 < rows && c + 1 < cols) {
        const offset = Math.max(width, Math.floor(spacing / 2));
        fill('torch', 'torch', x + offset, gy, z + offset);
        torches++;
      }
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
  return { ok: true, steps: plan.length, wood, planted, torches };
}
