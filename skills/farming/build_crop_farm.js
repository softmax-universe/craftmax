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
  const size = Math.min(9, int(p.size, 9, 5, 9) | 1);
  const cover = pick(p.cover, ['lily_pad', 'slab'], 'lily_pad') === 'slab' ? 'minecraft:oak_slab' : 'minecraft:lily_pad';
  const x1 = ox, z1 = oz, x2 = ox + size - 1, z2 = oz + size - 1;
  const cx = ox + (size - 1) / 2, cz = oz + (size - 1) / 2;
  const F = 'minecraft:farmland', fence = 'minecraft:oak_fence', post = 'minecraft:oak_log';
  const gx = cx;
  const bad = await run_([
    () => walk('approach', x1 - 2, gy, z1 - 2),
    () => fill('farmland_north', x1, gy, z1, x2, gy, cz - 1, F),
    () => fill('farmland_south', x1, gy, cz + 1, x2, gy, z2, F),
    () => fill('farmland_west', x1, gy, cz, cx - 1, gy, cz, F),
    () => fill('farmland_east', cx + 1, gy, cz, x2, gy, cz, F),
    () => put('water', 'minecraft:water', cx, gy, cz),
    () => put('water_cover', cover, cx, gy + 1, cz),
    () => fill('fence_north', x1 - 1, gy, z1 - 1, x2 + 1, gy, z1 - 1, fence),
    () => fill('fence_west', x1 - 1, gy, z1, x1 - 1, gy, z2, fence),
    () => fill('fence_east', x2 + 1, gy, z1, x2 + 1, gy, z2, fence),
    () => fill('fence_south_west', x1 - 1, gy, z2 + 1, gx - 1, gy, z2 + 1, fence),
    () => fill('fence_south_east', gx + 1, gy, z2 + 1, x2 + 1, gy, z2 + 1, fence),
    () => put('corner_post_nw', post, x1 - 1, gy, z1 - 1),
    () => put('corner_post_ne', post, x2 + 1, gy, z1 - 1),
    () => put('corner_post_sw', post, x1 - 1, gy, z2 + 1),
    () => put('corner_post_se', post, x2 + 1, gy, z2 + 1),
    () => put('torch_nw', 'minecraft:torch', x1 - 1, gy + 1, z1 - 1),
    () => put('torch_ne', 'minecraft:torch', x2 + 1, gy + 1, z1 - 1),
    () => put('torch_sw', 'minecraft:torch', x1 - 1, gy + 1, z2 + 1),
    () => put('torch_se', 'minecraft:torch', x2 + 1, gy + 1, z2 + 1)
  ]);
  if (bad) return bad;
  return { ok: true, size, water: { x: cx, y: gy, z: cz }, entrance: { x: gx, y: gy, z: z2 + 1 }, steps: done.length };
}
