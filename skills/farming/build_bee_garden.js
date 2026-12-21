async function run(ctx, params) {
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const p = params ?? {};
  const state = ctx.state();
  const pos = state?.pos || {};
  const ox = p.x ?? Math.floor(pos.x), gy = p.y ?? Math.floor(pos.y), oz = p.z ?? Math.floor(pos.z);
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!within(ox, -29999998, 29999991) ||
      !within(gy, -64, 318) ||
      !within(oz, -29999998, 29999991) ||
      (p.size !== undefined && !within(p.size, 5, 9)) ||
      (p.hives !== undefined && !within(p.hives, 1, 4)) ||
      (p.hive_block !== undefined && !['beehive', 'bee_nest'].includes(p.hive_block)) ||
      (p.flower !== undefined && !['dandelion', 'poppy', 'cornflower', 'oxeye_daisy', 'azure_bluet', 'allium'].includes(p.flower))) return { ok: false, reason: 'invalid_params' };
  const plan = [];
  const walk = (x, z) => plan.push(['approach', 'mc.goto', { x, y: gy + 1, z, r: 2 }]);
  // Area work auto-approaches each cell. Never replace occupied terrain.
  const fill = (step, block, x, y, z, x2 = x, z2 = z) =>
    plan.push([step, 'mc.fill_area', { x, y, z, x2, y2: y, z2, block: 'minecraft:' + block, mode: 'replace_air' }]);
  const size = p.size ?? 7, hives = p.hives ?? 2;
  const hive = p.hive_block ?? 'beehive', flower = p.flower ?? 'dandelion';
  const east = ox + size, south = oz + size, gx = ox + Math.floor(size / 2);
  walk(ox - 2, oz - 2);
  fill('north', 'oak_fence', ox - 1, gy, oz - 1, east);
  for (const x of [ox - 1, east]) fill('side', 'oak_fence', x, gy, oz, x, south - 1);
  fill('south_west', 'oak_fence', ox - 1, gy, south, gx - 1);
  fill('south_east', 'oak_fence', gx + 1, gy, south, east);
  fill('gate', 'oak_fence_gate', gx, gy, south);
  // Four distinct interior corners even in a 5x5 garden. Cover every fire
  // immediately with its hive and exclude smoke columns from flower runs.
  const sites = [[ox + 1, oz + 1], [east - 2, oz + 1], [ox + 1, south - 2], [east - 2, south - 2]].slice(0, hives);
  for (const [x, z] of sites) {
    fill('smoke', 'campfire', x, gy, z);
    fill('hive', hive, x, gy + 1, z);
  }
  for (let z = oz; z < south; z++) {
    let start = ox;
    for (let x = ox; x <= east; x++) {
      if (x !== east && !sites.some(([hx, hz]) => hx === x && hz === z)) continue;
      if (start < x) fill('flowers', flower, start, gy, z, x - 1);
      start = x + 1;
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
  return { ok: true, steps: plan.length, size, hives, hive, flower, gate: { x: gx, y: gy, z: south } };
}
