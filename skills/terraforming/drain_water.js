async function run(ctx, params) {
  const p = params && typeof params === "object" ? params : {};
  let completed = 0;
  const act = async (op, args) => {
    if (ctx.signal.aborted) throw { reason: "cancelled" };
    const r = await ctx.act(op, args);
    if (!r || r.ok === false || (r.status && r.status !== "done")) throw { reason: r && r.code || "action_failed", receipt: r };
    completed++; return r.evidence || {};
  };
  const n = (v,d,lo,hi) => Number.isFinite(v) ? Math.max(lo,Math.min(hi,Math.trunc(v))) : d;
  const pos = () => { const s=ctx.state()||{}; const q=s.pos||{}; return {x:Math.floor(Number.isFinite(q.x)?q.x:0),y:Math.floor(Number.isFinite(q.y)?q.y:64),z:Math.floor(Number.isFinite(q.z)?q.z:0)}; };
  const block = async (q,b) => { await act("mc.goto",{x:q.x,y:q.y+1,z:q.z,r:2}); await act("mc.place",{...q,block:"minecraft:"+b}); };
  try {
    const o=pos(), w=n(p.width,8,2,16), d=n(p.depth,4,1,12);
    for(let i=0;i<w;i+=2){ if(ctx.signal.aborted) throw {reason:"cancelled"}; await block({x:o.x+i,y:o.y,z:o.z},p.barrier||"sand"); await block({x:o.x+i,y:o.y,z:o.z+d},p.barrier||"sand"); }
    await act("mc.clear_area",{x1:o.x,y1:o.y+1,z1:o.z+1,x2:o.x+w,y2:o.y+d,z2:o.z+w});
  return {ok:true, completed};
  } catch (e) { return {ok:false, reason:e.reason||"execution_failed", completed, cancelled:ctx.signal.aborted}; }
}