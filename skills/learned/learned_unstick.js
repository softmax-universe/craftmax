async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const step = Math.max(1, Math.min(4, Math.trunc(Number(p.step ?? 2))));
  const st0 = ctx.state() || {};
  const p0 = st0.pos || { x: 0, y: 64, z: 0 };
  const x0 = Math.floor(p0.x), y0 = Math.floor(p0.y), z0 = Math.floor(p0.z);
  await ctx.act('mc.query', { what: 'ground' });
  const hops = [
    { x: x0, y: y0 + step, z: z0, r: 1 },
    { x: x0 + step, y: y0 + 1, z: z0, r: 1 },
    { x: x0 - step, y: y0 + 1, z: z0, r: 1 },
    { x: x0, y: y0 + 1, z: z0 + step, r: 1 },
    { x: x0, y: y0 + 1, z: z0 - step, r: 1 }
  ];
  for (let i = 0; i < hops.length; i++) {
    if (ctx.signal.aborted) return { ok: false, cancelled: true, attempts: i };
    const r = await ctx.act('mc.goto', hops[i]);
    if (!failed(r)) return { ok: true, escaped: true, attempts: i + 1, target: hops[i] };
  }
  return { ok: false, escaped: false, attempts: hops.length };
}
