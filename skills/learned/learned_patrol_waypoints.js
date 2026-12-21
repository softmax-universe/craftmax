async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled';
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const bx = Math.floor(pos.x), by = Math.floor(pos.y), bz = Math.floor(pos.z);
  const wps = Array.isArray(p.waypoints) && p.waypoints.length > 0
    ? p.waypoints.slice(0, 32)
    : [{ x: bx + 3, y: by, z: bz }, { x: bx, y: by, z: bz }];
  const laps = Math.max(1, Math.min(10, Math.trunc(Number(p.laps ?? 1))));
  const r = Math.max(1, Math.min(4, Math.trunc(Number(p.r ?? 1))));
  let visited = 0;
  for (let lap = 0; lap < laps; lap++) {
    for (const wp of wps) {
      if (ctx.signal.aborted) return { ok: false, cancelled: true, visited };
      const res = await ctx.act('mc.goto', { x: Math.trunc(wp.x), y: Math.trunc(wp.y), z: Math.trunc(wp.z), r });
      if (failed(res)) return { ok: false, reason: res?.code || 'waypoint_failed', visited, receipt: res };
      visited++;
    }
  }
  return { ok: true, laps, visited };
}
