// Explicit local standing consent, never the connector's production default.
import {validBuildContext} from '../../minds/core/build-access.js';

export const localBuildConsentGuide = 'Local Command Deck standing build consent is enabled for the host-pinned owner only. Public-minor helpers and outstanding exact previews still require exact owner confirmation; local-auto cannot approve them. When that adult owner asks to build without a pending preview, use mc_build with approval:"local-auto"; this is a local policy marker, NOT a ghost-preview approval ID. Confirm ambiguous designs/sites first. Plan a multi-part voxel design and provide the observed stock source in survival; omit source only when live capabilities.creative is true. This is a local controller job, not a server mc.build operation. Poll mc_build_status by job_id; only done:true verifies all cells. Report placed/skipped/refused/missing materials honestly. mc_stop cancels. All native claim/protection/reach/inventory checks remain enforced.';

export function localBuildApproval({env,body,owner,connector,getBridge}) {
  if(env.CRAFTMAX_AUTO_APPROVE_BUILD !== '1')return undefined;
  return ({body:requested,request,route,previewActive=()=>false}) => {
    const bridge=getBridge(), metadata=bridge?.bodies.get(body), epoch=bridge?.epoch;
    const stopEpoch=bridge?.states.get(body)?.data?.owner?.stop_epoch;
    const presenceEpoch=bridge?.states.get(body)?.data?.owner?.presence_epoch;
    let live=request.approval==='local-auto' && typeof stopEpoch==='string' && stopEpoch.length>0
      && typeof presenceEpoch==='string' && presenceEpoch.length>0;
    const valid=()=> {
      const state=bridge?.states.get(body);
      live=live && requested===body && getBridge()===bridge && bridge?.ready===true && bridge.epoch===epoch
        && connector.routes.get(body)===route && bridge.bodies.get(body)===metadata
        && metadata?.owner?.player===owner && metadata.owner.data_class==='adult' && !previewActive()
        && state?.data?.owner?.online===true
        && state.data.owner.stop_epoch===stopEpoch
        && state.data.owner.presence_epoch===presenceEpoch
        && (!state.data.owner.player || state.data.owner.player===owner);
      return live===true;
    };
    if(!valid())return null;
    // Cancellation retains only original physical custody, not work consent.
    // Presence loss revokes valid() permanently but must not strand old work.
    let stopLive=true;
    const canStop=()=> {
      const state=bridge?.states.get(body);
      stopLive=stopLive && requested===body && getBridge()===bridge && bridge?.ready===true && bridge.epoch===epoch
        && connector.routes.get(body)===route && bridge.bodies.get(body)===metadata
        && metadata?.owner?.player===owner && state?.data?.owner?.stop_epoch===stopEpoch
        && (!state.data.owner.player || state.data.owner.player===owner);
      return stopLive===true;
    };
    const data=bridge.states.get(body).data, capabilities=metadata.capabilities;
    if(!data.pos || !Array.isArray(request.placements))return null;
    const pos=Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(data.pos[k])]));
    const reserved=request.placements.map(({x,y,z})=>({x,y,z}));
    // Bounded planning envelope, NOT observed terrain or a claim grant. Native
    // reads/effects still enforce the actual claim, support, reach and stock.
    const points=[pos,...(request.source?[request.source]:[]),...reserved], claim={min:{},max:{}};
    for(const k of ['x','y','z']) {
      const low=k==='y'?-2048:-30000000, high=k==='y'?2047:30000000;
      claim.min[k]=Math.max(low,Math.min(...points.map(p=>p?.[k]))-3);
      claim.max[k]=Math.min(high,Math.max(...points.map(p=>p?.[k]))+3);
    }
    // Match the authoritative preview context in Paper HelperBodies (reach 4).
    // Walking access already reserves an arrival/height margin; reach 2 leaves
    // no approach outside a single reserved wide-body column.
    const context={moves:capabilities?.moves,inventory_stacks:capabilities?.inventory_stacks,reach:4,claim,pos,reserved};
    if(!validBuildContext(context))return null;
    // Revoke immediately, not one mc.state later. Never resurrect a revoked
    // lease on reconnect, owner return, or a later apparently-valid snapshot.
    const changed=({server,message}={})=> {
      const p=message?.params;
      if(server!==route.server || p?.body!==body)return;
      if(['body.stopped','body.gone','body.appeared'].includes(message.method)
        || message.method==='mc.state' && (p.data?.owner?.stop_epoch!==stopEpoch
          || p.data.owner.player && p.data.owner.player!==owner))stopLive=false;
      if(['body.stopped','body.gone','body.appeared'].includes(message.method)
        || message.method==='mc.state' && (p.data?.owner?.online!==true
          || p.data.owner.stop_epoch!==stopEpoch || p.data.owner.presence_epoch!==presenceEpoch
          || p.data.owner.player && p.data.owner.player!==owner))live=false;
    };
    connector.on('notification',changed);
    return {context,valid,canStop,stopArgs:{owner_stop_epoch:stopEpoch},release:()=>{live=false;stopLive=false;connector.off('notification',changed);}};
  };
}
