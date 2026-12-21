async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const int = (v, d, lo, hi) => { const n = Math.trunc(Number(v ?? d)); return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : d)); };
  const animal = ['cow', 'sheep', 'pig', 'chicken'].includes(p.animal) ? p.animal : 'cow';
  const pairs = int(p.pairs, 1, 1, 4);
  const start = (ctx.state() || {}).pos || { x: 0, y: 64, z: 0 };
  const sx = Math.floor(start.x), sy = Math.floor(start.y), sz = Math.floor(start.z);
  const ent = v => ({ x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z) });
  let gate = Number.isInteger(p.gate_x) && Number.isInteger(p.gate_y) && Number.isInteger(p.gate_z)
    ? { x: p.gate_x, y: p.gate_y, z: p.gate_z } : null;
  if (!gate) {
    const scan = await ctx.act('mc.query', { what: 'nearest_blocks' });
    if (failed(scan)) return { ok: false, reason: 'scan_failed', receipt: scan };
    const blocks = Array.isArray(scan?.evidence?.blocks) ? scan.evidence.blocks : [];
    const gates = blocks
      .filter(b => /fence_gate$/.test(b?.name || b?.block || ''))
      .map(b => ({ x: b.x ?? b.pos?.x, y: b.y ?? b.pos?.y, z: b.z ?? b.pos?.z }))
      .filter(b => Number.isInteger(b.x) && Number.isInteger(b.y) && Number.isInteger(b.z))
      .sort((a, b) => Math.abs(a.x - sx) + Math.abs(a.z - sz) - (Math.abs(b.x - sx) + Math.abs(b.z - sz)));
    gate = gates[0] || null;
  }
  if (!gate) return { ok: false, reason: 'no_gate_found' };
  const eq = await ctx.act('mc.query', { what: 'entities' });
  if (failed(eq)) return { ok: false, reason: 'entities_query_failed', receipt: eq };
  const list = Array.isArray(eq?.evidence?.entities) ? eq.evidence.entities : [];
  const inPen = list.filter(e => e?.pos && String(e.type || e.name || '').toLowerCase().includes(animal));
  const fed = [];
  const setGate = open => ctx.act('mc.interact', { x: gate.x, y: gate.y, z: gate.z, open });
  const leave = async why => {
    // Best-effort cleanup so the pen is never left open.
    await ctx.act('mc.goto', { x: gate.x, y: gate.y, z: gate.z, r: 2 });
    await setGate(false);
    return { ok: false, reason: why, fed: fed.length, gate };
  };
  let r = await ctx.act('mc.goto', { x: gate.x, y: gate.y, z: gate.z, r: 2 });
  if (failed(r)) return { ok: false, reason: r?.code || 'approach_gate_failed' };
  r = await setGate(true);
  if (failed(r)) return { ok: false, reason: r?.code || 'open_gate_failed' };
  const inside = inPen.length ? ent(inPen[0].pos) : { x: gate.x, y: gate.y, z: gate.z };
  r = await ctx.act('mc.goto', { x: inside.x, y: inside.y, z: inside.z, r: 2 });
  if (failed(r)) return leave(r?.code || 'enter_pen_failed');
  r = await setGate(false);
  if (failed(r)) return leave(r?.code || 'close_gate_failed');
  for (let i = 0; i < pairs; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, fed: fed.length };
    r = await ctx.act('mc.breed', { animal });
    if (failed(r)) break;
    fed.push(animal);
  }
  const reason = fed.length < pairs ? 'breed_stopped' : null;
  r = await ctx.act('mc.goto', { x: gate.x, y: gate.y, z: gate.z, r: 2 });
  if (!failed(r)) r = await setGate(true);
  if (!failed(r)) r = await ctx.act('mc.goto', { x: sx, y: sy, z: sz, r: 2 });
  if (!failed(r)) r = await setGate(false);
  if (failed(r)) return { ok: false, reason: r?.code || 'exit_pen_failed', pairs_fed: fed.length, gate };
  return { ok: fed.length > 0, animal, pairs_fed: fed.length, animals_seen: inPen.length, reason, gate };
}
