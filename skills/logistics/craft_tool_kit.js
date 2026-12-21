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
    const inv = await call('mc.query', {what:'inventory'});
    if (!Array.isArray(inv.inventory)) return {ok:false,reason:'unknown_inventory'};
    const material = ['stone','iron','diamond'].includes(p.material) ? p.material : 'iron';
    const ingredient = {stone:'minecraft:cobblestone',iron:'minecraft:iron_ingot',diamond:'minecraft:diamond'}[material];
    const stock = {};
    for (const s of inv.inventory) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      stock[s.item] = (stock[s.item] || 0)+s.count;
    }
    // Recipe graph is intentionally small: pre-made sticks, no speculative recursive crafting.
    const bill = [{item:ingredient,count:9},{item:'minecraft:stick',count:9},{item:'minecraft:coal',count:1}];
    const source = point(p.source) ? p.source : null;
    for (const row of bill) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      const shortage = Math.max(0,row.count-(stock[row.item] || 0));
      if (!shortage) continue;
      if (!source) return {ok:false,reason:'materials_required',item:row.item,shortage,completed};
      await move(source);
      const tk = await call('mc.take', {...source,item:row.item,count:shortage});
      const n = count(tk,row.item,shortage);
      stock[row.item] = (stock[row.item] || 0)+n;
      if (n < shortage) return {ok:false,reason:'stock_shortfall',item:row.item,completed};
    }
    if (point(p.table)) await move(p.table);
    const crafted = [];
    for (const suffix of ['pickaxe','axe','shovel','sword','torch']) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      const item = suffix === 'torch' ? 'minecraft:torch' : 'minecraft:'+material+'_'+suffix;
      const e = await call('mc.craft', {item,count:suffix === 'torch' ? 4 : 1});
      if (e.item !== item || !Number.isInteger(e.count) || e.count < (suffix === 'torch' ? 4 : 1)) throw {reason:'invalid_craft_evidence'};
      crafted.push({item,count:e.count}); completed++;
    }
    return {ok:true,completed,crafted};
  } catch (e) { return {ok:false,reason:e.reason || 'action_error',cancelled:!!e.cancelled,completed,delivered,inTransit}; }
}
