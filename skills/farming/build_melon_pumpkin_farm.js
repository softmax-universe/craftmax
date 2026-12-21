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
  const pairs = int(p.lane_pairs, 2, 1, 2);
  const len = int(p.length, 7, 5, 9);
  const pumpkin = pick(p.crop, ['melon', 'pumpkin'], 'melon') === 'pumpkin';
  const stem = pumpkin ? 'minecraft:pumpkin_stem' : 'minecraft:melon_stem';
  // Row v=0 is the irrigation channel; each side alternates farmland (stems) and dirt (fruit space).
  const row = (name, v, y, block) => fill(name, ox, y, oz + v, ox + len - 1, y, oz + v, block);
  const list = [
    () => walk('approach', ox, gy, oz - 1),
    () => row('water_channel', 0, gy, 'minecraft:water'),
    () => fill('cap_west', ox - 1, gy, oz, ox - 1, gy, oz, 'minecraft:dirt'),
    () => fill('cap_east', ox + len, gy, oz, ox + len, gy, oz, 'minecraft:dirt')
  ];
  for (const s of [-1, 1]) {
    for (let k = 0; k < pairs; k++) {
      const fv = s * (1 + 2 * k), dv = s * (2 + 2 * k);
      list.push(() => row(`farmland_${fv}`, fv, gy, 'minecraft:farmland'));
      list.push(() => row(`dirt_${dv}`, dv, gy, 'minecraft:dirt'));
      list.push(() => row(`stems_${fv}`, fv, gy + 1, stem));
    }
  }
  const bad = await run_(list);
  if (bad) return bad;
  return { ok: true, crop: pumpkin ? 'pumpkin' : 'melon', stem_cells: len * pairs * 2, steps: done.length };
}
