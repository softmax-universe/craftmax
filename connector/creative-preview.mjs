// Authenticated adapter owner UI is the sole approval producer. No model grants.
export function previewApproval(connector) {
  const call=async(body,args,route,current=()=>true)=>{
    const s=connector.servers.get(route?.server);
    if(!route?.capabilities.ops.includes('mc.preview')||!s)throw Error('preview_unavailable');
    const until=performance.now()+10000;let out;
    for(;;){
      if(!current()||connector.routes.get(body)!==route)return null;
      const remaining=until-performance.now();
      if(args.op==='cancel'&&remaining<=0)throw Error('preview_cleanup_unsent');
      const wait=Math.max(0,s.lastSend+s.connectionGap-connector.options.now(),(s.bodyNext.get(body)??0)-connector.options.now());
      if(args.op==='cancel'&&wait>=remaining)throw Error('preview_cleanup_unsent');
      if(wait>0){await new Promise(r=>setTimeout(r,Math.ceil(wait)+1));continue;}
      out=await connector.act('mc.preview',body,args,{deadline_s:10,admit:()=>current()&&connector.routes.get(body)===route});
      // A local paced disposition proves no send occurred. Only cleanup may
      // wait/retry it; adapter refusals and uncertain sends are never replayed.
      if(args.op!=='cancel'||out?.source!=='local'||out.result?.code!=='paced')break;
      if(performance.now()>=until)throw Error('preview_cleanup_unsent');
      await new Promise(r=>setTimeout(r,25));
    }
    if(out?.source!=='adapter'||out.result?.status!=='done')return null;
    return out.result.evidence.preview;
  };
  const approve=async({body,request,route,current=()=>true})=>{
    if(!route.capabilities.ops.includes('mc.preview'))throw Object.assign(Error('preview_unavailable'),{code:'preview_unavailable'});
    const p=await call(body,{op:'consume',approval:request.approval,digest:request.digest},route,current);
    if(!p||p.digest!==request.digest||p.revision!==request.revision||p.state!=='leased'||typeof p.lease!=='string')return null;
    let live=true,releasing;
    const release=()=>{
      live=false;
      // Share both completion and failure. Only a proven local-unsent refusal
      // may be attempted again; a missing/uncertain receipt is never replayed.
      if(!releasing)releasing=cancel(body,{op:'cancel',lease:p.lease},route).catch(e=>{
        if(e.message==='preview_cleanup_unsent')releasing=undefined;
        throw e;
      });
      return releasing;
    };
    return {previewLease:p.lease,context:{...p.context,reserved:request.placements.map(({x,y,z})=>({x,y,z}))},valid:()=>live&&connector.routes.get(body)===route,
      release,
      refresh:async()=>{
        if(!live||connector.routes.get(body)!==route)return false;
        const next=await call(body,{op:'check',lease:p.lease,digest:request.digest},route);
        live=live&&connector.routes.get(body)===route&&!!next&&next.lease===p.lease&&next.digest===request.digest&&next.state==='leased';return live;
      }};
  };
  const cancel=async(body,args,route)=>{
    const receipt=await call(body,args,route);
    if(receipt?.state!=='cancelled')throw Error('preview_cleanup_uncertain');
    return receipt;
  };
  approve.cancel=({body,request,route})=>cancel(body,{op:'cancel',approval:request.approval},route);
  return approve;
}
