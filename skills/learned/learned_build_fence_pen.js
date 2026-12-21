async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  let cx = Number.isInteger(p.x) ? p.x : Math.floor(pos.x);
  let cy = Number.isInteger(p.y) ? p.y : Math.floor(pos.y);
  let cz = Number.isInteger(p.z) ? p.z : Math.floor(pos.z);
  let trackedEntity = null;
  if (typeof p.entity_type === 'string' && p.entity_type.length > 0) {
    const eq = await ctx.act('mc.query', { what: 'entities' });
    const list = Array.isArray(eq?.evidence?.entities) ? eq.evidence.entities : [];
    const want = p.entity_type.toLowerCase();
    const match = list.find(e => String(e?.type || e?.name || '').toLowerCase().includes(want));
    if (match && match.pos) {
      cx = Math.floor(match.pos.x);
      cy = Math.floor(match.pos.y);
      cz = Math.floor(match.pos.z);
      trackedEntity = match.id || match.type || want;
    }
  }
  const w = Math.max(3, Math.min(12, Math.trunc(Number(p.width ?? 5))));
  const d = Math.max(3, Math.min(12, Math.trunc(Number(p.depth ?? w))));
  const fence = typeof p.fence_block === 'string' && p.fence_block.includes(':') ? p.fence_block : 'minecraft:oak_fence';
  const gate = typeof p.gate_block === 'string' && p.gate_block.includes(':') ? p.gate_block : 'minecraft:oak_fence_gate';
  const x1 = cx - Math.floor(w / 2), x2 = x1 + w - 1;
  const z1 = cz - Math.floor(d / 2), z2 = z1 + d - 1;
  const sides = [
    { x: x1, y: cy, z: z1, x2: x2, y2: cy, z2: z1 },
    { x: x1, y: cy, z: z2, x2: x2, y2: cy, z2: z2 },
    { x: x1, y: cy, z: z1 + 1, x2: x1, y2: cy, z2: z2 - 1 },
    { x: x2, y: cy, z: z1 + 1, x2: x2, y2: cy, z2: z2 - 1 }
  ];
  for (const s of sides) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true };
    await ctx.act('mc.goto', { x: s.x, y: cy + 1, z: s.z, r: 3 });
    const r = await ctx.act('mc.fill_area', { ...s, block: fence });
    if (failed(r)) return { ok: false, reason: r?.code || 'fence_side_failed', receipt: r };
  }
  const gx = Math.floor((x1 + x2) / 2);
  await ctx.act('mc.place', { x: gx, y: cy, z: z2, block: gate });
  return { ok: true, center: { x: cx, y: cy, z: cz }, bounds: { x1, x2, z1, z2, y: cy }, trackedEntity };
}
