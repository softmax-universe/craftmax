async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  let completed = 0;
  const call = async (op, args) => {
    if (ctx.signal.aborted) throw { reason: 'cancelled', cancelled: true };
    const r = await ctx.act(op, args);
    if (!r || r.ok === false || r.status !== 'done') throw { reason: r?.code || 'unconfirmed_receipt', receipt: r || null };
    return r.evidence || {};
  };
  const integer = (v, d, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  const point = a => a && [a.x,a.y,a.z].every(Number.isInteger);
  const apart = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+Math.abs(a.z-b.z)>1;
  const move = async a => call('mc.goto', {x:a.x,y:a.y,z:a.z,r:2});
  const count = (e,item,max) => {
    if (e.item !== item || !Number.isInteger(e.count) || e.count < 1 || e.count > max) throw {reason:'invalid_count_evidence'};
    return e.count;
  };
  let inTransit = 0, delivered = 0;
  const haul = async (source,destination,item,n) => {
    if (!apart(source,destination)) throw {reason:'container_alias'};
    await move(source);
    const tk = await call('mc.take', {...source,item,count:n});
    inTransit = count(tk,item,n);
    await move(destination);
    const st = await call('mc.store', {...destination,item,count:inTransit});
    const stored = count(st,item,inTransit);
    delivered += stored; inTransit -= stored;
    if (inTransit) throw {reason:'partial_store'};
    completed++;
    return stored;
  };
  try {
    // An observation also makes a no-parameter dry trial safe: no arbitrary storage defaults.
    await call('mc.query', {what:'inventory'});
    const sources = Array.isArray(p.sources) ? p.sources.slice(0,8) : [];
    const list = Array.isArray(p.shopping_list) ? p.shopping_list.slice(0,8) : [];
    if (!point(p.destination) || !sources.length || !list.length) return {ok:false,reason:'shopping_list_and_endpoints_required'};
    if (sources.some(s => !point(s) || !apart(s,p.destination))) return {ok:false,reason:'container_alias_or_invalid_source'};
    let transfers = 0;
    for (const row of list) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      let remaining = integer(row.count,0,1,512);
      if (!remaining || typeof row.item !== 'string') throw {reason:'invalid_shopping_list'};
      for (const source of sources) {
        if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
        if (!remaining) break;
        await move(source);
        const v = await call('mc.view_container', source);
        if (!Array.isArray(v.items)) throw {reason:'unknown_container_contents'};
        let available = v.items.filter(s => s.item === row.item).reduce((n,s) => n+s.count,0);
        while (available > 0 && remaining > 0) {
          if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
          if (++transfers > 16) throw {reason:'transfer_budget'};
          const n = await haul(source,p.destination,row.item,Math.min(64,available,remaining));
          available -= n; remaining -= n;
        }
      }
      if (remaining) return {ok:false,reason:'stock_shortfall',item:row.item,remaining,delivered,inTransit,completed};
    }
    return {ok:true,delivered,inTransit,completed};
  } catch (e) { return {ok:false,reason:e.reason || 'action_error',cancelled:!!e.cancelled,completed,delivered,inTransit}; }
}
