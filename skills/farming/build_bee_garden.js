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
  const size = int(p.size, 7, 5, 9);
  const hives = int(p.hives, 2, 1, 4);
  const hive = pick(p.hive_block, ['beehive', 'bee_nest'], 'beehive');
  const flower = pick(p.flower, ['dandelion', 'poppy', 'cornflower', 'oxeye_daisy', 'azure_bluet', 'allium'], 'dandelion');
  const x1 = ox, z1 = oz, x2 = ox + size - 1, z2 = oz + size - 1;
  const cz = oz + (size >> 1), gx = ox + (size >> 1);
  const fence = 'minecraft:oak_fence';
  const list = [
    () => walk('approach', x1 - 2, gy, z1 - 2),
    () => fill('fence_north', x1 - 1, gy, z1 - 1, x2 + 1, gy, z1 - 1, fence),
    () => fill('fence_west', x1 - 1, gy, z1, x1 - 1, gy, z2, fence),
    () => fill('fence_east', x2 + 1, gy, z1, x2 + 1, gy, z2, fence),
    () => fill('fence_south_west', x1 - 1, gy, z2 + 1, gx - 1, gy, z2 + 1, fence),
    () => fill('fence_south_east', gx + 1, gy, z2 + 1, x2 + 1, gy, z2 + 1, fence),
    () => put('gate', 'minecraft:oak_fence_gate', gx, gy, z2 + 1)
  ];
  const gap = Math.max(1, Math.floor((size - 1) / (hives + 1)));
  for (let i = 0; i < hives; i++) {
    const hx = Math.min(x2 - 1, x1 + gap * (i + 1));
    list.push(() => put(`campfire_${i}`, 'minecraft:campfire', hx, gy, cz));
    list.push(() => put(`${hive}_${i}`, `minecraft:${hive}`, hx, gy + 1, cz));
  }
  list.push(() => fill('flower_bed', x1, gy, z1, x2, gy, z2, `minecraft:${flower}`));
  const bad = await run_(list);
  if (bad) return bad;
  return { ok: true, size, hives, hive, flower, gate: { x: gx, y: gy, z: z2 + 1 }, steps: done.length };
}
