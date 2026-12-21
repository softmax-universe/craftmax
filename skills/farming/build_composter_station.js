async function run(ctx, params) {
  if (ctx.signal.aborted) return { ok: false, cancelled: true };
  const p = params ?? {};
  const state = ctx.state();
  const pos = state?.pos || {};
  const ox = p.x ?? Math.floor(pos.x), gy = p.y ?? Math.floor(pos.y), oz = p.z ?? Math.floor(pos.z);
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!within(ox, -30000000, 29999985) ||
      !within(gy, -64, 317) ||
      !within(oz, -29999999, 30000000) ||
      (p.count !== undefined && !within(p.count, 1, 6)) ||
      (p.spacing !== undefined && !within(p.spacing, 1, 3))) return { ok: false, reason: 'invalid_params' };
  const plan = [];
  const walk = (x, z) => plan.push(['approach', 'mc.goto', { x, y: gy + 1, z, r: 2 }]);
  const put = (step, block, x, y, state) => plan.push([step, 'mc.place',
    { x, y, z: oz, block: 'minecraft:' + block, ...(state ? { state } : {}) }]);
  const stations = p.count ?? 3, spacing = p.spacing ?? 2;
  for (let i = 0; i < stations; i++) {
    const x = ox + i * spacing;
    walk(x, oz - 1);
    put('chest', 'chest', x, gy);
    put('hopper', 'hopper', x, gy + 1, '[facing=down]');
    put('composter', 'composter', x, gy + 2);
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
    if (!Array.isArray(e?.changed) || !e.changed.some(c => c.to === args.block &&
        c.pos?.x === args.x && c.pos.y === args.y && c.pos.z === args.z))
      return { ok: false, reason: 'unconfirmed_placement', step };
  }
  return { ok: true, steps: plan.length, stations, spacing, first: { x: ox, y: gy + 2, z: oz } };
}
