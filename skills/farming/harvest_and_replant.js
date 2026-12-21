async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const int = (v, d, lo, hi) => { const n = Math.trunc(Number(v ?? d)); return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : d)); };
  const crops = {
    wheat: { item: 'minecraft:wheat', seed: 'minecraft:wheat_seeds' },
    carrots: { item: 'minecraft:carrot', seed: 'minecraft:carrot' },
    potatoes: { item: 'minecraft:potato', seed: 'minecraft:potato' },
    beetroots: { item: 'minecraft:beetroot', seed: 'minecraft:beetroot_seeds' }
  };
  const crop = Object.hasOwn(crops, p.crop) ? p.crop : 'wheat';
  const batch = int(p.batch, 16, 1, 64);
  const maxBatches = int(p.max_batches, 4, 1, 8);
  const keep = int(p.keep, 0, 0, 64);
  const deposit = p.deposit !== false;
  const pos = (ctx.state() || {}).pos || { x: 0, y: 64, z: 0 };
  let harvested = 0, replanted = 0, batches = 0, stored = 0, note = null;
  for (let i = 0; i < maxBatches; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, harvested, replanted };
    const r = await ctx.act('mc.harvest', { crop, count: batch, replant: true });
    if (failed(r)) {
      if (harvested === 0) return { ok: false, reason: r?.code || 'harvest_failed', crop };
      note = r?.code || 'harvest_stopped';
      break;
    }
    const changed = Number(r?.evidence?.changed) || 0;
    harvested += changed;
    replanted += Number(r?.evidence?.replanted) || 0;
    batches++;
    if (changed < batch) break;
  }
  const missing = Math.min(8, Math.max(0, harvested - replanted));
  if (missing > 0 && !ctx.signal.aborted) {
    const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
    const blocks = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
    const soil = blocks
      .filter(b => (b?.name || b?.block) === 'minecraft:farmland')
      .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z }))
      .filter(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z));
    for (const s of soil.slice(0, missing)) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true, harvested, replanted };
      const t = await ctx.act('mc.till_sow', { x: s.x, y: s.y, z: s.z, seed: crops[crop].seed });
      if (failed(t)) { note = t?.code || 'replant_stopped'; break; }
      replanted++;
    }
  }
  const surplus = harvested - keep;
  if (deposit && surplus > 0 && !ctx.signal.aborted) {
    const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
    const blocks = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
    const chests = blocks
      .filter(b => /^minecraft:(chest|trapped_chest|barrel)$/.test(b?.name || b?.block || ''))
      .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z }))
      .filter(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z))
      .sort((a, b) => Math.abs(a.x - pos.x) + Math.abs(a.y - pos.y) + Math.abs(a.z - pos.z) - (Math.abs(b.x - pos.x) + Math.abs(b.y - pos.y) + Math.abs(b.z - pos.z)));
    if (chests.length === 0) note = note || 'no_chest_visible';
    else {
      const c = chests[0];
      const mv = await ctx.act('mc.goto', { x: c.x, y: c.y, z: c.z, r: 3 });
      if (failed(mv)) note = mv?.code || 'approach_chest_failed';
      else {
        const s = await ctx.act('mc.store', { x: c.x, y: c.y, z: c.z, item: crops[crop].item, count: surplus });
        if (failed(s)) note = s?.code || 'store_failed';
        else stored = Number(s?.evidence?.count) || surplus;
      }
    }
  }
  return { ok: true, crop, batches, harvested, replanted, stored, note };
}
