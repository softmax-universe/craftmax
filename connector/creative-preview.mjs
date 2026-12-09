// Authenticated adapter owner UI is the sole approval producer. No model grants.
export function previewApproval(connector) {
  const call=async(body,args,route,current=()=>true)=>{
    const s=connector.servers.get(route?.server);
    if(!route?.capabilities.ops.includes('mc.preview')||!s)throw Error('preview_unavailable');
    for(;;){if(!current()||connector.routes.get(body)!==route)return null;const wait=Math.max(0,s.lastSend+s.connectionGap-connector.options.now(),(s.bodyNext.get(body)??0)-connector.options.now());if(wait<=0)break;await new Promise(r=>setTimeout(r,Math.ceil(wait)+1));}
    const out=await connector.act('mc.preview',body,args,{deadline_s:10,admit:()=>current()&&connector.routes.get(body)===route});
    if(out?.source!=='adapter'||out.result?.status!=='done')return null;
    return out.result.evidence.preview;
  };
  const approve=async({body,request,route,current=()=>true})=>{
    if(!route.capabilities.ops.includes('mc.preview'))return null;
    const p=await call(body,{op:'consume',approval:request.approval,digest:request.digest},route,current);
    if(!p||p.digest!==request.digest||p.revision!==request.revision||p.state!=='leased'||typeof p.lease!=='string')return null;
    let live=true,released=false;
    return {previewLease:p.lease,context:{...p.context,reserved:request.placements.map(({x,y,z})=>({x,y,z}))},valid:()=>live&&connector.routes.get(body)===route,
      release:async()=>{live=false;if(released)return;released=true;await call(body,{op:'cancel',lease:p.lease},route);},
      refresh:async()=>{
        if(!live||connector.routes.get(body)!==route)return false;
        const next=await call(body,{op:'check',lease:p.lease,digest:request.digest},route);
        live=!!next&&next.lease===p.lease&&next.digest===request.digest&&next.state==='leased';return live;
      }};
  };
  approve.cancel=({body,request,route})=>call(body,{op:'cancel',approval:request.approval},route);
  return approve;
}
