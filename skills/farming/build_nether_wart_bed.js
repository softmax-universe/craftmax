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
  const beds = int(p.beds, 2, 1, 4);
  const len = int(p.length, 5, 3, 9);
  const frame = pick(p.frame_block, ['minecraft:nether_bricks', 'minecraft:red_nether_bricks', 'minecraft:blackstone', 'minecraft:stone_bricks'], 'minecraft:nether_bricks');
  let planted = 0;
  for (let b = 0; b < beds; b++) {
    const z0 = oz + b * 6;
    const bad = await run_([
      () => walk(`approach_${b}`, ox - 1, gy, z0 - 1),
      () => fill(`frame_${b}`, ox, gy, z0, ox + len + 1, gy, z0 + 4, frame, { hollow: true }),
      () => fill(`soul_sand_${b}`, ox + 1, gy, z0 + 1, ox + len, gy, z0 + 3, 'minecraft:soul_sand'),
      () => fill(`nether_wart_${b}`, ox + 1, gy + 1, z0 + 1, ox + len, gy + 1, z0 + 3, 'minecraft:nether_wart')
    ]);
    if (bad) return bad;
    planted += len * 3;
  }
  return { ok: true, beds, bed_cells: len * 3, wart_cells: planted, walkway_rows: beds - 1, steps: done.length };
}
