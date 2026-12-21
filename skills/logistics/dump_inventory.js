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
  const category = item => {
    if (/(_pickaxe|_axe|_shovel|_sword|_hoe|_helmet|_boots|_leggings|_chestplate|bow|shield|shears)$/.test(item)) return 'tools';
    if (/(apple|bread|carrot|potato|beef|porkchop|chicken|mutton|cod|salmon|melon|berries|cookie|stew)/.test(item)) return 'food';
    if (/(ore|raw_|ingot|diamond|emerald|coal|redstone|lapis|quartz|ancient_debris)/.test(item)) return 'ore';
    if (/(_log|_wood|_planks|_stem|_hyphae|_sapling|stick|bamboo)/.test(item)) return 'wood';
    if (/(stone|granite|diorite|andesite|deepslate|tuff|dirt|gravel|sand|netherrack|basalt|blackstone|brick)/.test(item)) return 'stone';
    return null;
  };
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
    const scan = await call('mc.query', {what:'nearest_blocks'});
    if (!Array.isArray(scan.blocks)) return {ok:false,reason:'no_container_observations'};
    const chests = [];
    for (const b of scan.blocks) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      if (chests.length >= 8) break;
      if (!['minecraft:chest','minecraft:trapped_chest','minecraft:barrel'].includes(b.block) || !point(b.pos)) continue;
      // Skip adjacent coordinates conservatively: double-chest halves alias the same inventory.
      if (chests.some(c => !apart(c.pos,b.pos))) continue;
      await move(b.pos);
      const v = await call('mc.view_container', b.pos);
      if (!Array.isArray(v.items)) throw {reason:'unknown_container_contents'};
      const totals = {}, weights = {};
      for (const s of v.items) {
        if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
        if (typeof s.item !== 'string' || !Number.isInteger(s.count) || s.count < 1) throw {reason:'invalid_stack'};
        totals[s.item] = (totals[s.item] || 0) + s.count;
        const c = category(s.item);
        if (c) weights[c] = (weights[c] || 0) + s.count;
      }
      const cats = Object.keys(weights).sort((a,b) => weights[b]-weights[a] || a.localeCompare(b));
      chests.push({pos:b.pos,totals,category:cats[0] || null});
    }
    const destinations = {};
    for (const c of chests) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      if (c.category && !destinations[c.category]) destinations[c.category] = c.pos;
    }
    let kept = 0, unmatched = 0;
    const totals = {};
    for (const s of inv.inventory) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      if (typeof s.item !== 'string' || !Number.isInteger(s.count) || s.count < 1) throw {reason:'invalid_stack'};
      // Unknown items, tools, all food, lights and owner keep-list are protected.
      const cat = category(s.item);
      if (!cat || cat === 'tools' || cat === 'food' || /(torch|lantern)/.test(s.item) || (p.keep || []).includes(s.item)) { kept += s.count; continue; }
      totals[s.item] = (totals[s.item] || 0)+s.count;
    }
    for (const item of Object.keys(totals)) {
      if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
      const dst = destinations[category(item)];
      if (!dst) {unmatched += totals[item]; continue;}
      let remaining = totals[item];
      while (remaining > 0) {
        if (ctx.signal.aborted) throw {reason:'cancelled',cancelled:true};
        if (completed >= 16) throw {reason:'transfer_budget'};
        await move(dst);
        const n = Math.min(64,remaining);
        const e = await call('mc.store', {...dst,item,count:n});
        const stored = count(e,item,n);
        delivered += stored; remaining -= stored; completed++;
        if (stored !== n) throw {reason:'partial_store'};
      }
    }
    return {ok:unmatched === 0,reason:unmatched ? 'unmatched_stock' : 'deposited',completed,delivered,kept,unmatched};
  } catch (e) { return {ok:false,reason:e.reason || 'action_error',cancelled:!!e.cancelled,completed,delivered,inTransit}; }
}
