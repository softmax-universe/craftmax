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
    if(Array.isArray(evidence.skipped) && evidence.skipped.some(s=>!(["already_air","already_placed","filtered","occupied"].includes(s.reason || s.code)))) throw {reason:"partial_action"};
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
    const r=n(p.radius,2,2,3), count=Math.min(n(p.count,8,1,16),(2*r+1)*(2*r+1));
    const palette=["dandelion","poppy","azalea","oak_leaves","mossy_cobblestone","oxeye_daisy"];
    // Preflight the surface so planting only targets observed natural air cells above ground.
    const m=await act("mc.query",{what:"heightmap",center:{x:o.x,z:o.z},radius:r});
    const size=2*r+1;
    if(m.truncated || m.origin?.x!==o.x-r || m.origin?.z!==o.z-r ||
        m.heights?.length!==size || m.surfaces?.length!==size ||
        m.heights.some(row=>!Array.isArray(row) || row.length!==size) ||
        m.surfaces.some(row=>typeof row!=="string" || row.length!==size)) {
      return {ok:false,reason:"heightmap_incomplete",completed};
    }
    const cells=[];
    for(let i=0;i<size*size;i++) {
      const index=(i*2) % (size*size), cx=index%size, cz=Math.floor(index/size);
      if(cells.some(c=>c[0]===cx && c[1]===cz)) continue;
      const h=m.heights[cz][cx];
      if(m.surfaces[cz][cx]==="N" && Number.isInteger(h) && Math.abs(h-o.y)<=1) cells.push([cx,cz,h]);
    }
    if(cells.length<count) return {ok:false,reason:"not_enough_open_ground",completed};
    for(let i=0;i<count;i++) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      const c=cells[i], wx=m.origin.x+c[0], wz=m.origin.z+c[1], wy=c[2]+1;
      // Single-cell fill_area uses replace_air semantics, so occupied cells are skipped, never replaced.
      await act("mc.fill_area",{x:wx,y:wy,z:wz,x2:wx,y2:wy,z2:wz,block:"minecraft:"+palette[i%palette.length]});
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