async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const good = r => r && r.ok !== false && r.status === 'done';
  const stop = reason => ({ ok: false, reason, completed });
  let completed = 0;
  const act = async (op, args) => {
    if (ctx.signal.aborted) return null;
    return await ctx.act(op, args);
  };
  const initial = await act('mc.query', { what: 'nearest_blocks' });
  if (!good(initial)) return stop(ctx.signal.aborted ? 'cancelled' : 'scan_failed');
  const pos = ctx.state()?.pos;
  if (!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) return stop('position_unknown');
  const dirs = { north: [0,-1], south: [0,1], east: [1,0], west: [-1,0] };
  const dir = p.dir ?? 'north';
  if (!dirs[dir]) return stop('invalid_direction');
  const [dx,dz] = dirs[dir];
  const x = Math.floor(pos.x), z = Math.floor(pos.z), y = p.y ?? Math.floor(pos.y);
  const length = p.length ?? 6, branch = p.branch_length ?? 3;
  if (!Number.isInteger(y) || y < -63 || y > 318 || !Number.isInteger(length) || length < 3 || length > 24 || !Number.isInteger(branch) || branch < 1 || branch > 12) return stop('invalid_params');
  // Require the caller to reach the requested level; never bore a blind vertical shaft.
  if (Math.floor(pos.y) !== y) return stop('reach_target_level_first');
  const dig = async (direction, sx, sz, count) => await act('skill.call', {
    id: 'excavation/dig_tunnel', params: { dir: direction, width: 1, height: 2, length: count, step: 1, start_x: sx, start_y: y, start_z: sz }
  });
  for (let offset = 0; offset < length; offset += 3) {
    if (ctx.signal.aborted) return stop('cancelled');
    const segment = Math.min(3, length-offset);
    const main = await dig(dir, x+dx*offset, z+dz*offset, segment);
    if (!good(main) || main.evidence?.result?.ok === false) return stop('main_corridor_failed');
    completed += segment;
    if (completed % 3 !== 0) continue;
    const bx = x+dx*completed, bz = z+dz*completed;
    for (const side of (dx ? ['north','south'] : ['east','west'])) {
      if (ctx.signal.aborted) return stop('cancelled');
      const mv = await act('mc.goto', { x: bx, y, z: bz, r: 1 });
      if (!good(mv)) return stop('junction_return_failed');
      const result = await dig(side, bx, bz, branch);
      if (!good(result) || result.evidence?.result?.ok === false) return stop('branch_failed');
    }
    const back = await act('mc.goto', { x: bx, y, z: bz, r: 1 });
    if (!good(back)) return stop('junction_return_failed');
  }
  return { ok: true, completed, spacing: 3, branch_length: branch };
}
