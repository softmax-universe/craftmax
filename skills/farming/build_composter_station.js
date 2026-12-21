async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const int = (v, d, lo, hi) => { const n = Math.trunc(Number(v ?? d)); return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : d)); };
  const pick = (v, allowed, d) => (typeof v === 'string' && allowed.includes(v) ? v : d);
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const ox = Number.isInteger(p.x) ? p.x : Math.floor(pos.x);
  const gy = Number.isInteger(p.y) ? p.y : Math.floor(pos.y);
  const oz = Number.isInteger(p.z) ? p.z : Math.floor(pos.z);
  const mode = p.replace_ground === true ? 'replace_natural' : 'replace_air';
  const done = [];
  const step = async (name, op, args) => {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, done: done.length };
    const r = await ctx.act(op, args);
    if (failed(r)) return { ok: false, reason: r?.code || 'act_failed', step: name, done: done.length };
    done.push(name);
    return null;
  };
  const fill = (name, x, y, z, x2, y2, z2, block, extra) =>
    step(name, 'mc.fill_area', { x, y, z, x2, y2, z2, block, mode, ...(extra || {}) });
  const put = (name, block, x, y, z, state) =>
    step(name, 'mc.place', state ? { block, x, y, z, state } : { block, x, y, z });
  const walk = (name, x, y, z) => step(name, 'mc.goto', { x, y: y + 1, z, r: 3 });
  const run_ = async list => { for (const f of list) { const bad = await f(); if (bad) return bad; } return null; };
  const count = int(p.count, 3, 1, 6);
  const spacing = int(p.spacing, 2, 1, 3);
  const bad0 = await run_([() => walk('approach', ox, gy, oz - 1)]);
  if (bad0) return bad0;
  for (let i = 0; i < count; i++) {
    const x = ox + i * spacing;
    // Column, bottom to top: chest collects, hopper funnels bone meal, composter sits on top.
    const bad = await run_([
      () => put(`chest_${i}`, 'minecraft:chest', x, gy, oz),
      () => put(`hopper_${i}`, 'minecraft:hopper', x, gy + 1, oz, '[facing=down]'),
      () => put(`composter_${i}`, 'minecraft:composter', x, gy + 2, oz)
    ]);
    if (bad) return bad;
  }
  return { ok: true, stations: count, spacing, first: { x: ox, y: gy + 2, z: oz }, steps: done.length };
}
