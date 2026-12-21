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
  // Split inclusive boxes without exceeding the smallest body's 96-cell cap.
  const area = async (op,x,y,z,x2,y2,z2,extra) => {
    const pending=[[x,y,z,x2,y2,z2]];
    while(pending.length) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      const b=pending.pop(), dx=b[3]-b[0]+1,dy=b[4]-b[1]+1,dz=b[5]-b[2]+1;
      if(dx*dy*dz<=96) {
        await act(op,{x:b[0],y:b[1],z:b[2],x2:b[3],y2:b[4],z2:b[5],...extra});
      } else {
        const axis=dy>1?1:(dx>=dz?0:2), mid=Math.floor((b[axis]+b[axis+3])/2);
        const low=b.slice(), high=b.slice(); low[axis+3]=mid; high[axis]=mid+1;
        if(axis===1 && op==="mc.clear_area") pending.push(low,high);
        else pending.push(high,low);
      }
    }
  };
  const fill = async (x,y,z,x2,y2,z2,b) => {
    await area("mc.clear_area",x,y,z,x2,y2,z2,{});
    await area("mc.fill_area",x,y,z,x2,y2,z2,{block:"minecraft:"+b});
  };
  const clear = (x,y,z,x2,y2,z2) => area("mc.clear_area",x,y,z,x2,y2,z2,{});
  try {
    const s=ctx.state()||{}, q=s.pos;
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z)) return {ok:false,reason:"position_unknown"};
    const ground=await act("mc.query",{what:"ground"});
    const g=ground.ground && ground.ground.pos;
    if (!g || !Number.isInteger(g.y)) return {ok:false,reason:"ground_unknown",completed};
    const o={x:Math.floor(q.x),y:g.y,z:Math.floor(q.z)};
    const r=n(p.radius,2,2,3), dep=n(p.depth,1,1,2);
    // Observe containment first: every natural cell around the basin must reach the water level.
    const hm=await act("mc.query",{what:"heightmap",center:{x:o.x,z:o.z},radius:r+1});
    const size=2*r+3;
    if(hm.truncated || hm.origin?.x!==o.x-r-1 || hm.origin?.z!==o.z-r-1 ||
        hm.heights?.length!==size || hm.surfaces?.length!==size ||
        hm.heights.some(row=>!Array.isArray(row) || row.length!==size) ||
        hm.surfaces.some(row=>typeof row!=="string" || row.length!==size)) {
      return {ok:false,reason:"heightmap_incomplete",completed};
    }
    const span=x=>Math.floor(Math.sqrt(r*r-x*x));
    const inBasin=(x,z)=>Math.abs(x)<=r && Math.abs(z)<=span(x);
    for(let x=-r;x<=r;x++) for(let z=-span(x);z<=span(x);z++) {
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        if(inBasin(x+dx,z+dz)) continue;
        const cx=x+dx+r+1, cz=z+dz+r+1;
        if(hm.surfaces[cz][cx]!=="N" || !Number.isInteger(hm.heights[cz][cx]) || hm.heights[cz][cx]<o.y) {
          return {ok:false,reason:"basin_not_contained",completed};
        }
      }
    }
    const basin=[];
    for(let x=-r;x<=r;x++) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      const sp=span(x);
      const bottom=o.y-Math.max(1,Math.round(dep*Math.sqrt(1-x*x/(r*r+1))));
      await clear(o.x+x,bottom+1,o.z-sp,o.x+x,o.y,o.z+sp);
      await fill(o.x+x,bottom,o.z-sp,o.x+x,bottom,o.z+sp,p.liner||"clay");
      basin.push([o.x+x,bottom+1,o.z-sp,o.x+x,o.y,o.z+sp]);
    }
    // Line the whole basin before adding source water.
    for(const row of basin) await area("mc.fill_area",...row,{block:"minecraft:water"});
    if(plan.length+completed>80) return {ok:false,reason:"plan_exceeds_budget",completed,planned:plan.length};
    executing=true;
    for(const [op,args] of plan) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      await act(op,args);
    }
    return {ok:true,completed};
  } catch(e) { return {ok:false,reason:e.reason||"execution_failed",completed,cancelled:ctx.signal.aborted}; }
}
