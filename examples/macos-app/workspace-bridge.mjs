// Optional native observation only. Never sends commands, captures audio or retries admission.
// Called after DOM insertion, not merely when an SSE message arrives.
export function createWorkspaceBridge(window) {
  const rendered=new Set();
  // Steering reuses a turn: only the matching submitted message is delivery.
  const deliveryId=value=>JSON.stringify([value.id,value.text]);
  const post=value=>{
    if(window.webkit?.messageHandlers?.craftmaxWorkspace)window.dispatchEvent?.(new window.CustomEvent('craftmax-workspace-observation',{detail:value}));
    window.webkit?.messageHandlers?.craftmaxWorkspace?.postMessage(value);
  };
  return {
    health(overview) { post({type:'health',overview:{status:overview.status,state:overview.state,bodies:overview.bodies,workspace:overview.workspace,server_session:overview.server_session}}); },
    lost() { post({type:'lost'}); },
    admitted(result) {
      if(result?.accepted!==true || typeof result.id!=='string')return;
      post({type:'admitted',id:deliveryId(result)});
      if(rendered.has(deliveryId(result)))post({type:'rendered',id:deliveryId(result)});
    },
    rendered(message) {
      if(message?.role!=='user' || typeof message.id!=='string')return;
      rendered.add(deliveryId(message));
      if(rendered.size>600)rendered.delete(rendered.values().next().value);
      post({type:'rendered',id:deliveryId(message)});
    },
  };
}
