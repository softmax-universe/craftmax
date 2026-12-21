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
    const len=n(p.length,12,2,48), width=n(p.width,2,1,6);
    const ex=n(p.end_x,o.x+len-1,o.x-48,o.x+48), ez=n(p.end_z,o.z,o.z-48,o.z+48);
    if ((Number.isFinite(p.end_x) && p.end_x!==ex) || (Number.isFinite(p.end_z) && p.end_z!==ez)) return {ok:false,reason:"endpoint_out_of_range",completed};
    const channel=new Set(), bed=new Set();
    const key=(x,z)=>x+","+z;
    const add=(x,z)=>{
      for(let dx=0;dx<width;dx++) for(let dz=0;dz<width;dz++) {
        if(ctx.signal.aborted) throw {reason:"cancelled"};
        channel.add(key(x+dx-Math.floor(width/2),z+dz-Math.floor(width/2)));
      }
    };
    for(let x=Math.min(o.x,ex);x<=Math.max(o.x,ex);x++) {if(ctx.signal.aborted) throw {reason:"cancelled"}; add(x,o.z);}
    for(let z=Math.min(o.z,ez);z<=Math.max(o.z,ez);z++) {if(ctx.signal.aborted) throw {reason:"cancelled"}; add(ex,z);}
    const banks=new Set();
    for(const cell of channel) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      const [x,z]=cell.split(",").map(Number); bed.add(cell);
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const neighbor=key(x+dx,z+dz);
        if(!channel.has(neighbor)) {banks.add(neighbor); bed.add(neighbor);}
      }
    }
    const rows=async(cells,y,y2,block)=>{
      const sorted=[...cells].map(v=>v.split(",").map(Number)).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
      for(let i=0;i<sorted.length;i++) {
        if(ctx.signal.aborted) throw {reason:"cancelled"};
        const [x,z]=sorted[i]; let end=z;
        while(i+1<sorted.length && sorted[i+1][0]===x && sorted[i+1][1]===end+1) {if(ctx.signal.aborted) throw {reason:"cancelled"}; end=sorted[++i][1];}
        if(block) await fill(x,y,z,x,y2,end,block); else await clear(x,y,z,x,y2,end);
      }
    };
    await rows(channel,o.y-1,o.y,null);
    await rows(bed,o.y-2,o.y-2,p.liner||"gravel");
    await rows(banks,o.y-1,o.y,p.liner||"gravel");
    if(plan.length+completed>240) return {ok:false,reason:"plan_exceeds_budget",completed,planned:plan.length};
    executing=true;
    for(const [op,args] of plan) {
      if(ctx.signal.aborted) throw {reason:"cancelled"};
      await act(op,args);
    }
    return {ok:true,completed};
  } catch(e) { return {ok:false,reason:e.reason||"execution_failed",completed,cancelled:ctx.signal.aborted}; }
}