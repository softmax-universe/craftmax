async function run(ctx, params) {
  const { animal = 'cow', pairs = 1, gate_x: x, gate_y: y, gate_z: z } = params ?? {};
  let gate, animals_seen = 0, pairs_fed = 0, gate_closed = null, exited = false;
  const result = reason => ({ ok: !reason, reason, animal, pairs_fed, animals_seen, gate,
    gate_closed, exited, cancelled: ctx.signal.aborted });
  if (ctx.signal.aborted) return result('cancelled');
  const valid = g => g && [g.x, g.y, g.z].every(Number.isInteger) &&
    Math.abs(g.x) <= 29999998 && Math.abs(g.z) <= 29999998 && g.y >= -64 && g.y <= 319;
  if (![x, y, z].every(v => v === undefined)) gate = { x, y, z };
  if ((gate && !valid(gate)) || !['cow', 'sheep', 'pig', 'chicken'].includes(animal) ||
      !Number.isInteger(pairs) || pairs < 1 || pairs > 4) return result('invalid_params');
  const state = ctx.state();
  const ops = state?.capabilities?.ops;
  if (Array.isArray(ops) && !['mc.interact', 'mc.breed'].every(op => ops.includes(op)))
    return result('unsupported');
  const start = state?.pos;
  if (!start || ![start.x, start.y, start.z].every(Number.isFinite)) return result('missing_position');
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw new Error('cancelled');
    const r = await ctx.act(op, args);
    if (ctx.signal.aborted) throw new Error('cancelled');
    if (r?.status !== 'done' || r.ok === false) {
      const error = new Error(r?.code || 'act_failed');
      error.rejected = r?.status === 'rejected';
      throw error;
    }
    return r.evidence ?? {};
  };
  const setGate = async open => {
    const e = await act('mc.interact', { ...gate, open });
    if (e.open !== open || e.pos?.x !== gate.x || e.pos.y !== gate.y || e.pos.z !== gate.z)
      throw new Error('gate_unconfirmed');
    gate_closed = !open;
  };
  try {
    if (!gate) {
      const { blocks } = await act('mc.query', { what: 'nearest_blocks' });
      const distance = g => Math.hypot(g.x - start.x, g.y - start.y, g.z - start.z);
      gate = (blocks ?? []).filter(b => /^minecraft:[a-z_]+_fence_gate$/.test(b?.block) && valid(b.pos))
        .map(b => b.pos).sort((a, b) => distance(a) - distance(b))[0];
      if (!gate) return result('no_gate_found');
    }
    // Start outside. Cross only to the near side of the animals, within gate reach.
    const axis = Math.abs(start.x - gate.x) > Math.abs(start.z - gate.z) ? 'x' : 'z';
    const sign = Math.sign(gate[axis] - start[axis]);
    if (!sign) return result('ambiguous_gate_side');
    const side = pos => (pos[axis] - gate[axis]) * sign;
    const { entities } = await act('mc.query', { what: 'entities' });
    animals_seen = (entities ?? []).filter(e => e?.kind === 'minecraft:' + animal && !e.name &&
      e.pos && side(e.pos) > 0 && Math.abs(e.pos.y - gate.y) <= 1 &&
      Math.hypot(e.pos.x - gate.x, e.pos.z - gate.z) <= 5).length;
    if (animals_seen < pairs * 2) return result('insufficient_animals');
    const move = async direction => {
      const target = { ...gate, [axis]: gate[axis] + direction * sign * 2 };
      const { pos } = await act('mc.goto', { ...target, r: 1 });
      if (!pos || !(side(pos) * direction > 0) ||
          Math.hypot(pos.x - gate.x, pos.y - gate.y, pos.z - gate.z) > 3)
        throw new Error('crossing_unconfirmed');
    };
    const cross = async direction => {
      let needsClose = true;
      try {
        try { await setGate(true); }
        catch (error) {
          // A rejected open made no change. An interrupted open can be ambiguous.
          needsClose = !error.rejected;
          if (needsClose) gate_closed = null;
          throw error;
        }
        await move(direction);
      } finally {
        // Close locally even after a refused movement. A cancelled runtime forbids further acts.
        if (needsClose && !ctx.signal.aborted) {
          try { await setGate(false); }
          catch (error) {
            if (ctx.signal.aborted || error.rejected) throw error;
            await setGate(false);
          }
        }
      }
    };
    await move(-1);
    await cross(1);
    let exitError = null;
    try {
      while (pairs_fed < pairs) {
        const e = await act('mc.breed', { animal });
        if (e.animal !== animal || e.fed !== 2) throw new Error('feeding_unconfirmed');
        pairs_fed++;
      }
    } finally {
      if (!ctx.signal.aborted) {
        try {
          await cross(-1);
          exited = true;
        } catch (err) {
          // mc.breed can leave food in hand while mc.interact requires an empty hand.
          if (pairs_fed > 0 && gate_closed === true && err?.rejected && err.message === 'unsupported') {
            exitError = new Error('exit_requires_empty_hand');
          } else {
            throw err;
          }
        }
      }
    }
    if (exitError) throw exitError;
    return result(ctx.signal.aborted ? 'cancelled' : null);
  } catch (error) {
    return result(ctx.signal.aborted ? 'cancelled' : error.message || 'unsupported');
  }
}
