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
    const o=pos(), r=n(p.radius,4,1,16);
    for(let x=-r;x<=r;x+=2){ for(let z=-r;z<=r;z+=2){ if(ctx.signal.aborted) throw {reason:"cancelled"}; await act("mc.query",{what:"heightmap",x:o.x+x,z:o.z+z,r:2}); } }
  return {ok:true, completed};
  } catch (e) { return {ok:false, reason:e.reason||"execution_failed", completed, cancelled:ctx.signal.aborted}; }
}