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
    const outputs = {'minecraft:raw_iron':'minecraft:iron_ingot','minecraft:raw_gold':'minecraft:gold_ingot','minecraft:raw_copper':'minecraft:copper_ingot','minecraft:sand':'minecraft:glass','minecraft:cobblestone':'minecraft:stone'};
    const item = p.item || 'minecraft:raw_iron';
    if (!outputs[item] || !point(p.destination)) return {ok:false,reason:'valid_item_and_destination_required'};
    if (!Array.isArray(inv.inventory)) return {ok:false,reason:'unknown_inventory'};
    const stock = id => inv.inventory.filter(s => s.item === id).reduce((n,s) => n+s.count,0);
    const requested = integer(p.count,8,1,64);
    if (stock(item) < requested || stock('minecraft:coal')+stock('minecraft:charcoal') < Math.ceil(requested/8)) return {ok:false,reason:'input_or_fuel_shortfall'};
    const near = await call('mc.query', {what:'nearest_blocks'});
    const furnaces = (near.blocks || []).filter(b => b.block === 'minecraft:furnace' && point(b.pos)).slice(0,8);
    if (!furnaces.length) return {ok:false,reason:'no_furnace'};
    let remaining = requested;
    for (let batch = 0; batch < 8 && remaining > 0; batch++) {
      const f = furnaces[batch % furnaces.length];
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      if (!remaining) break;
      await move(f.pos);
      // mc.smelt owns adapter load/fuel/wait/collect and refuses non-empty/unowned furnaces.
      // Paper uses a detached recipe transaction, not vanilla slot automation.
      const n = Math.min(8,remaining);
      const e = await call('mc.smelt', {item,count:n});
      inTransit = count(e,outputs[item],n);
      remaining -= inTransit;
      await move(p.destination);
      const st = await call('mc.store', {...p.destination,item:e.item,count:inTransit});
      const stored = count(st,e.item,inTransit);
      delivered += stored; inTransit -= stored; completed++;
      if (inTransit) throw {reason:'partial_store'};
    }
    return {ok:remaining === 0,reason:remaining ? 'more_furnaces_or_invocation_needed' : 'smelted',remaining,delivered,inTransit,completed};
  } catch (e) { return {ok:false,reason:e.reason || 'action_error',cancelled:!!e.cancelled,completed,delivered,inTransit}; }
}
