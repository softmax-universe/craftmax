async function run(ctx, params) {
  // Prepared, empty site required. y is the foundation level (roof: eave level).
  // Bounded batches return an explicit anchor and cursor; never resume a failed act.
  const p = params && typeof params === 'object' ? params : {};
  const bad = r => !r || r.ok === false || (r.status !== undefined && r.status !== 'done');
  const num = (v, d, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  const material = (v, d) => typeof v === 'string' && /^minecraft:[a-z0-9_]+$/.test(v) && !['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air', 'minecraft:water', 'minecraft:lava'].includes(v) ? v : d;
  let completed = 0;
  const anchor = {};
  let lastReceipt = null;
  let lastOp = null;
  const call = async (op, args) => {
    if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
    const receipt = await ctx.act(op, args);
    lastReceipt = receipt || null;
    lastOp = op;
    if (bad(receipt)) throw { reason: 'action_failed', op, receipt: receipt || null };
    if (op === 'mc.fill_area') {
      const e = receipt.evidence;
      if (!e || !Array.isArray(e.changed) || !Array.isArray(e.skipped) ||
          e.skipped.some(s => s.code !== 'already_placed') ||
          e.changed.length + e.skipped.length !== args.x2 - args.x + 1)
        throw { reason: 'area_incomplete', op, receipt };
    }
    return receipt;
  };
  try {
    const pos = (ctx.state() || {}).pos;
    if ((!pos || ![pos.x, pos.y, pos.z].every(Number.isFinite)) && !['x','y','z'].every(k => Number.isInteger(p[k]))) return { ok: false, reason: 'position_unknown' };
    const x = num(p.x, Math.floor(pos?.x || 0), -29999900, 29999900);
    const z = num(p.z, Math.floor(pos?.z || 0), -29999900, 29999900);
    let y = num(p.y, null, -2000, 2000);
    if (y === null) {
      const q = await call('mc.query', { what: 'ground' });
      const g = (q.evidence || q.data || {}).ground;
      if (!Number.isInteger(g?.pos?.y) || g.pos.x !== x || g.pos.z !== z) return { ok: false, reason: 'explicit_foundation_y_required' };
      y = g.pos.y + 1;
    }
    Object.assign(anchor, { x, y, z });
    const cells = new Map();
    const add = (a,b,c,block,face) => {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      cells.set(a+','+b+','+c, { x:x+a, y:y+b, z:z+c, block, ...(face ? {face} : {}) });
    };
    const box = (a,b,c,d,e,f,block) => {
      for(let j=b;j<=e;j++) for(let k=c;k<=f;k++) for(let i=a;i<=d;i++) {
        if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
        add(i,j,k,block);
      }
    };
    const block = material(p.block, 'minecraft:stone_bricks');

    const w=num(p.width,8,1,24), h=num(p.height,5,1,16), pct=num(p.percentage,30,0,100), seed=num(p.seed,1,0,1000000);
    const variants=['minecraft:cracked_stone_bricks','minecraft:mossy_stone_bricks','minecraft:andesite','minecraft:cobblestone'];
    const plain=['minecraft:stone','minecraft:stone_bricks','minecraft:bricks'];
    const near=(ctx.state() || {}).near;
    if(!Array.isArray(near)) return {ok:false,reason:'observed_wall_required',anchor};
    // Cursor is intentionally unsupported: observations change after painting.
    if(p.start_index) return {ok:false,reason:'texture_requires_fresh_observation',anchor};
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      if(ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      const a=p.axis==='z'?0:i, c=p.axis==='z'?i:0;
      const row=near.find(v=>v.pos?.x===x+a && v.pos?.y===y+j && v.pos?.z===z+c);
      if(!row || !plain.includes(row.block))continue;
      const hash=((i+1)*73856093 ^ (j+1)*19349663 ^ seed*83492791)>>>0;
      if(hash%100<pct) {
        add(a,j,c,variants[(hash>>>8)%variants.length]);
        cells.get(a+','+j+','+c).expected=row.block;
      }
    }

    // Coalesce only adjacent X cells; short runs stay below body area caps.
    const ordered = Array.from(cells.values()).sort((a,b) => a.y-b.y || a.z-b.z || a.x-b.x);
    const plan = [];
    for (const c of ordered) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      const prev = plan[plan.length-1];
      if (!c.face && !c.expected && prev && !prev.face && !prev.expected && prev.block===c.block && prev.y===c.y && prev.z===c.z && prev.x2===c.x-1 && prev.x2-prev.x<7) prev.x2=c.x;
      else plan.push({...c, x2:c.x});
    }
    const start = num(p.start_index, 0, 0, 20000);
    const limit = num(p.max_steps, 16, 1, 16);
    if (start > plan.length) return { ok:false, reason:'cursor_out_of_range', anchor };
    for (let i=start;i<Math.min(plan.length,start+limit);i++) {
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
      const c=plan[i];
      await call('mc.goto', {x:c.x, y:c.y+1, z:c.z-1, r:3});
      if(c.expected) await call('mc.dig',{x:c.x,y:c.y,z:c.z,expectedBlock:c.expected});
      if (c.x2===c.x) {
        const args={x:c.x,y:c.y,z:c.z,block:c.block};
        if(c.face) args.face=c.face;
        await call('mc.place',args);
      } else await call('mc.fill_area',{x:c.x,y:c.y,z:c.z,x2:c.x2,y2:c.y,z2:c.z,block:c.block});
      completed++;
      if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
    }
    const next=start+completed;
    return { ok:true, complete:next===plan.length, completed, total_steps:plan.length,
      next_index:next===plan.length ? null : next, anchor,
      continuation:next===plan.length ? null : {...p,...anchor,start_index:0} };
  } catch (failure) {
    return { ok:false, reason:failure.reason || 'execution_error', cancelled:failure.cancelled===true,
      completed, anchor, next_index:null, op:failure.op || lastOp, receipt:failure.receipt || lastReceipt };
  }
}
