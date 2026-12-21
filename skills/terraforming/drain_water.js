async function run(ctx, params) {
  const p = params && typeof params === "object" ? params : {};
  let completed = 0;
  const plan=[];
  let executing=false;
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw {reason: "cancelled"};
    if(op!=="mc.query" && !executing) {plan.push([op,args]); return {};}
    const r = await ctx.act(op, args);
    if (!r || r.ok === false || (r.status && r.status !== "done")) throw {reason: r && r.code || "action_failed"};
    const evidence=r.evidence || {};
    if(Array.isArray(evidence.skipped) && evidence.skipped.some(s=>!(["already_air","already_placed","filtered"].includes(s.reason || s.code)))) throw {reason:"partial_action"};
    completed++; return evidence;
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
    const w=n(p.width,8,3,16), d=n(p.depth,4,1,12);
    const radius=Math.ceil((w-1)/2), cx=o.x+Math.floor((w-1)/2),cz=o.z+Math.floor((w-1)/2);
    const map=await act("mc.query",{what:"heightmap",center:{x:cx,z:cz},radius});
    if(map.truncated || !map.origin || !Array.isArray(map.heights) || !Array.isArray(map.surfaces)) return {ok:false,reason:"water_unknown",completed};
    let top=null;
    for(let x=0;x<w;x++) for(let z=0;z<w;z++) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      const ix=o.x+x-map.origin.x,iz=o.z+z-map.origin.z;
      if(!map.surfaces[iz] || map.surfaces[iz][ix]!=="W" || !Number.isInteger(map.heights[iz][ix])) return {ok:false,reason:"not_water",completed};
      const h=map.heights[iz][ix];
      if(top!==null && top!==h) return {ok:false,reason:"uneven_water",completed}; top=h;
    }
    const y=top-d+1;
    // Filtered clears never excavate the seabed or unrelated structures.
    const seal=async(x,z,x2,z2)=>{
      await area("mc.clear_area",x,y,z,x2,top,z2,{blocks:["minecraft:water"]});
      await area("mc.fill_area",x,y,z,x2,top,z2,{block:"minecraft:"+(p.barrier||"sand")});
    };
    await seal(o.x,o.z,o.x+w-1,o.z);
    await seal(o.x,o.z+w-1,o.x+w-1,o.z+w-1);
    await seal(o.x,o.z+1,o.x,o.z+w-2);
    await seal(o.x+w-1,o.z+1,o.x+w-1,o.z+w-2);
    await area("mc.clear_area",o.x+1,y,o.z+1,o.x+w-2,top,o.z+w-2,{blocks:["minecraft:water"]});
    await area("mc.fill_area",o.x+1,y,o.z+1,o.x+w-2,top,o.z+w-2,{block:"minecraft:sand"});
    await area("mc.clear_area",o.x+1,y,o.z+1,o.x+w-2,top,o.z+w-2,{blocks:["minecraft:sand"]});
    if(plan.length+completed>240) return {ok:false,reason:"plan_exceeds_budget",completed,planned:plan.length};
    executing=true;
    for(const [op,args] of plan) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      await act(op,args);
    }
    return {ok:true,completed};
  } catch(e) { return {ok:false,reason:e.reason||"execution_failed",completed,cancelled:ctx.signal.aborted}; }
}