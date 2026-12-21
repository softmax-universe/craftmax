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
  const rows = int(p.rows, 3, 1, 4);
  const cols = int(p.cols, 3, 1, 4);
  const gap = int(p.spacing, 4, 3, 6);
  const wood = pick(p.wood, ['oak', 'birch', 'spruce', 'jungle', 'acacia', 'dark_oak', 'cherry'], 'oak');
  const sapling = `minecraft:${wood}_sapling`;
  const bad = await run_([() => walk('approach', ox, gy, oz)]);
  if (bad) return bad;
  let planted = 0, torches = 0;
  for (let r = 0; r < rows; r++) {
    const wz = oz + r * gap;
    const mv = await walk(`row_${r}`, ox, gy, wz - 1);
    if (mv) return mv;
    for (let c = 0; c < cols; c++) {
      const wx = ox + c * gap;
      const pad = await put(`pad_${r}_${c}`, 'minecraft:dirt', wx, gy, wz);
      if (pad) return pad;
      const sap = await put(`sapling_${r}_${c}`, sapling, wx, gy + 1, wz);
      if (sap) return sap;
      planted++;
    }
    if (r < rows - 1) {
      for (let c = 0; c < cols - 1; c++) {
        const t = await put(`torch_${r}_${c}`, 'minecraft:torch', ox + c * gap + (gap >> 1), gy, wz + (gap >> 1));
        if (t) return t;
        torches++;
      }
    }
  }
  return { ok: true, wood, planted, torches, steps: done.length };
}
