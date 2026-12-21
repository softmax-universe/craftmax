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
    const r=n(p.radius,2,1,3);
    const m=await act("mc.query",{what:"heightmap",center:{x:o.x,z:o.z},radius:r});
    const size=2*r+1;
    if(m.truncated || m.origin?.x!==o.x-r || m.origin?.z!==o.z-r ||
        m.heights?.length!==size || m.surfaces?.length!==size ||
        m.heights.some(row=>!Array.isArray(row) || row.length!==size) ||
        m.surfaces.some(row=>typeof row!=="string" || row.length!==size)) {
      return {ok:false,reason:"heightmap_incomplete",completed};
    }
    const h=m.heights;
    for(let z=1;z<h.length-1;z++) for(let x=1;x<h[z].length-1;x++) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      const cells=[[z,x],[z-1,x],[z+1,x],[z,x-1],[z,x+1]];
      if(cells.some(c=>!m.surfaces[c[0]] || m.surfaces[c[0]][c[1]]!=="N" || !Number.isInteger(h[c[0]][c[1]]))) continue;
      const y=h[z][x], target=Math.round(cells.reduce((a,c)=>a+h[c[0]][c[1]],0)/5);
      if(Math.abs(target-y)>4) return {ok:false,reason:"slope_too_steep",completed};
      const wx=m.origin.x+x,wz=m.origin.z+z;
      if(target<y) await clear(wx,target+1,wz,wx,y,wz);
      if(target>y) await fill(wx,y+1,wz,wx,target,wz,"dirt");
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
