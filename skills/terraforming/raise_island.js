async function run(ctx, params) {
  const p = params && typeof params === "object" ? params : {};
  let completed = 0;
  const plan=[];
  let executing=false;
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw {reason: "cancelled"};
    if(op!=="mc.query" && !executing) {plan.push([op,args]); return {};}
    const r = await ctx.act(op, args);
    if (r?.status !== "done" || r.ok === false) throw {reason: r && r.code || "action_failed"};
    const evidence=r.evidence || {};
    if(Array.isArray(evidence.skipped) && evidence.skipped.some(s=>!(["already_air","already_placed","filtered"].includes(s.reason || s.code)))) throw {reason:"partial_action"};
    completed++;
    if (ctx.signal.aborted) throw {reason: "cancelled"};
    return evidence;
  };
  const n = (v,d,lo,hi) => Number.isFinite(v) ? Math.max(lo,Math.min(hi,Math.trunc(v))) : d;
  try {
    const s=ctx.state()||{}, q=s.pos;
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z)) return {ok:false,reason:"position_unknown"};
    const ground=await act("mc.query",{what:"ground"});
    const g=ground.ground?.pos;
    const seabed=ground.seabed_y ?? g?.y;
    if (!Number.isInteger(seabed)) return {ok:false,reason:"ground_unknown",completed};
    const o={x:Math.floor(q.x),y:seabed,z:Math.floor(q.z)};
    const r=2, height=n(p.height,2,1,4);
    const map=await act("mc.query",{what:"heightmap",center:{x:o.x,z:o.z},radius:r});
    if(map.truncated || !map.origin || !Array.isArray(map.heights) || !Array.isArray(map.surfaces)) {
      return {ok:false,reason:"water_unknown",completed};
    }
    const top=map.heights[o.z-map.origin.z]?.[o.x-map.origin.x];
    if(!Number.isInteger(top) || top<=o.y) return {ok:false,reason:"not_water",completed};

    // Heightmap reports the top water block. A one-column-wide projection
    // supplies an unoccluded vertical section through each row of the footprint.
    const low=top-4;
    const floorBlocks=new Set(["minecraft:stone","minecraft:dirt","minecraft:gravel",
      "minecraft:sand","minecraft:red_sand","minecraft:clay","minecraft:deepslate",
      "minecraft:sandstone","minecraft:red_sandstone","minecraft:mud"]);
    for(let z=-r;z<=r;z++) {
      const span=Math.floor(Math.sqrt(r*r-z*z));
      const wz=o.z+z, x0=o.x-span, x1=o.x+span;
      for(let x=x0;x<=x1;x++) {
        const row=wz-map.origin.z, col=x-map.origin.x;
        if(map.surfaces[row]?.[col]!=="W" || map.heights[row]?.[col]!==top) {
          return {ok:false,reason:"uneven_or_unknown_water",completed};
        }
      }
      const section=await act("mc.query",{what:"voxel_projection",min:{x:x0,y:low,z:wz},max:{x:x1,y:top,z:wz}});
      if(section.truncated || !section.legend || section.side_view?.length!==top-low+1) {
        return {ok:false,reason:"seabed_unknown",completed};
      }
      for(let x=x0;x<=x1;x++) {
        if(ctx.signal.aborted) throw {reason:"cancelled"};
        let bed=top;
        const blockAt = y => section.legend[section.side_view[top-y]?.[x-x0]];
        while(bed>=low && blockAt(bed)==="minecraft:water") bed--;
        const support=bed>=low && blockAt(bed);
        if(bed===top || !support || !floorBlocks.has(support)) {
          return {ok:false,reason:"seabed_unknown",completed};
        }
        const distance=Math.ceil(Math.hypot(x-o.x,z));
        const rise=distance<=1?height:Math.min(height,2*(r-distance+1));
        const column = (y,y2) => ({x,y,z:wz,x2:x,y2,z2:wz});
        await act("mc.clear_area",{...column(bed+1,top),blocks:["minecraft:water"]});
        await act("mc.fill_area",{...column(bed+1,top+rise-1),block:"minecraft:"+(p.fill||"dirt")});
        await act("mc.fill_area",{...column(top+rise,top+rise),block:"minecraft:"+(p.top||"grass_block")});
      }
    }
    if(plan.length+completed>80) return {ok:false,reason:"plan_exceeds_budget",completed,planned:plan.length};
    executing=true;
    for(const [op,args] of plan) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      await act(op,args);
    }
    return {ok:true,completed};
  } catch(e) { return {ok:false,reason:e.reason||"execution_failed",completed,cancelled:ctx.signal.aborted}; }
}
