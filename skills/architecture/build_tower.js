async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const solid = (v, def) => (typeof v === 'string' && v.includes(':') && !/^minecraft:(cave_|void_)?air$/.test(v) ? v : def);
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const x1 = Math.trunc(Number(p.x ?? Math.floor(pos.x) + 2));
  const y0 = Math.trunc(Number(p.y ?? Math.floor(pos.y)));
  const z1 = Math.trunc(Number(p.z ?? Math.floor(pos.z) + 2));
  const w = Math.max(5, Math.min(10, Math.trunc(Number(p.width ?? 5))));
  const stories = Math.max(1, Math.min(6, Math.trunc(Number(p.stories ?? 3))));
  const sh = Math.max(3, Math.min(5, Math.trunc(Number(p.story_height ?? 4))));
  const wall = solid(p.wall_block, 'minecraft:stone_bricks');
  const floor = solid(p.floor_block, 'minecraft:oak_planks');
  const x2 = x1 + w - 1, z2 = z1 + w - 1;
  let builtStories = 0;
  for (let s = 0; s < stories; s++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, builtStories };
    const fy = y0 + s * sh;
    const wy2 = fy + sh - 1;
    const mv = await ctx.act('mc.goto', { x: x1 - 1, y: fy + 1, z: z1 - 1, r: 3 });
    if (failed(mv)) return { ok: false, reason: mv?.code || 'tower_goto_failed', builtStories, receipt: mv };
    const fl = await ctx.act('mc.fill_area', { x: x1, y: fy, z: z1, x2, y2: fy, z2, block: floor });
    if (failed(fl)) return { ok: false, reason: fl?.code || 'tower_floor_failed', builtStories, receipt: fl };
    if (s > 0) {
      const shaft = await ctx.act('mc.dig', { x: x1 + 1, y: fy, z: z1 + 1 });
      if (failed(shaft)) return { ok: false, reason: shaft?.code || 'tower_shaft_failed', builtStories, receipt: shaft };
    }
    const sides = [
      { x: x1, y: fy + 1, z: z1, x2, y2: wy2, z2: z1 },
      { x: x1, y: fy + 1, z: z2, x2, y2: wy2, z2 },
      { x: x1, y: fy + 1, z: z1 + 1, x2: x1, y2: wy2, z2: z2 - 1 },
      { x: x2, y: fy + 1, z: z1 + 1, x2, y2: wy2, z2: z2 - 1 }
    ];
    for (const side of sides) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true, builtStories };
      const r = await ctx.act('mc.fill_area', { ...side, block: wall });
      if (failed(r)) return { ok: false, reason: r?.code || 'tower_wall_failed', builtStories, receipt: r };
    }
    builtStories++;
  }
  if (ctx.signal.aborted) return { ok: false, cancelled: true, builtStories };
  const roofY = y0 + stories * sh;
  const rf = await ctx.act('mc.fill_area', { x: x1, y: roofY, z: z1, x2, y2: roofY, z2, block: wall });
  if (failed(rf)) return { ok: false, reason: rf?.code || 'tower_roof_failed', builtStories, receipt: rf };
  const doorX = Math.floor((x1 + x2) / 2);
  for (const dy of [1, 2]) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, builtStories };
    const dg = await ctx.act('mc.dig', { x: doorX, y: y0 + dy, z: z1 });
    if (failed(dg)) return { ok: false, reason: dg?.code || 'tower_door_failed', builtStories, receipt: dg };
  }
  return { ok: true, builtStories, topY: roofY, doorway: { x: doorX, y: y0 + 1, z: z1 } };
}
