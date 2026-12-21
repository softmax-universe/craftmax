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
    const o=pos(), len=n(p.length,12,2,48), width=n(p.width,2,1,6);
    for(let i=0;i<len;i+=2){ if(ctx.signal.aborted) throw {reason:"cancelled"}; for(let w=-width;w<=width;w+=2) await act("mc.clear_area",{x1:o.x+i,y1:o.y-2,z1:o.z+w,x2:o.x+i,y2:o.y,z2:o.z+w}); await block({x:o.x+i,y:o.y-2,z:o.z},p.liner||"gravel"); }
  return {ok:true, completed};
  } catch (e) { return {ok:false, reason:e.reason||"execution_failed", completed, cancelled:ctx.signal.aborted}; }
}