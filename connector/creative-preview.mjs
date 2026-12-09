// Authenticated adapter owner UI is the sole approval producer. No model grants.
export function previewApproval(connector) {
  const call=async(body,args)=>{
    const route=connector.routes.get(body),s=connector.servers.get(route?.server);
    if(!route?.capabilities.ops.includes('mc.preview')||!s)throw Error('preview_unavailable');
    // Same ordinary transport pacing as builds; never retry a refused/uncertain call.
    for(;;){const wait=Math.max(0,s.lastSend+s.connectionGap-connector.options.now(),(s.bodyNext.get(body)??0)-connector.options.now());if(wait<=0)break;await new Promise(r=>setTimeout(r,Math.ceil(wait)+1));}
    const out=await connector.act('mc.preview',body,args,{deadline_s:10});
    if(out?.source!=='adapter'||out.result?.status!=='done')return null;
    return out.result.evidence.preview;
  };
  return async({body,request,route})=>{
    if(!route.capabilities.ops.includes('mc.preview'))return null;
    const p=await call(body,{op:'consume',approval:request.approval,digest:request.digest});
    if(!p||p.digest!==request.digest||p.revision!==request.revision||p.state!=='leased'||typeof p.lease!=='string')return null;
    let current=true;
    return {previewLease:p.lease,context:{...p.context,reserved:request.placements.map(({x,y,z})=>({x,y,z}))},valid:()=>current&&connector.routes.get(body)===route,
      refresh:async()=>{
        if(!current||connector.routes.get(body)!==route)return false;
        const next=await call(body,{op:'check',lease:p.lease,digest:request.digest});
        current=!!next&&next.lease===p.lease&&next.digest===request.digest&&next.state==='leased';return current;
      }};
  };
}
