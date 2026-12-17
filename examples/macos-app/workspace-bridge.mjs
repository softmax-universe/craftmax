// Optional native observation only. Never sends commands, captures audio or retries admission.
// Called after DOM insertion, not merely when an SSE message arrives.
export function createWorkspaceBridge(window) {
  const rendered=new Set();
  const post=value=>{
    if(window.webkit?.messageHandlers?.craftmaxWorkspace)window.dispatchEvent?.(new window.CustomEvent('craftmax-workspace-observation',{detail:value}));
    window.webkit?.messageHandlers?.craftmaxWorkspace?.postMessage(value);
  };
  return {
    health(overview) { post({type:'health',overview:{status:overview.status,state:overview.state,bodies:overview.bodies,workspace:overview.workspace,server_session:overview.server_session}}); },
    lost() { post({type:'lost'}); },
    admitted(result) {
      if(result?.accepted!==true || typeof result.id!=='string')return;
      post({type:'admitted',id:result.id});
      if(rendered.has(result.id))post({type:'rendered',id:result.id});
    },
    rendered(message) {
      if(message?.role!=='user' || typeof message.id!=='string')return;
      rendered.add(message.id);
      if(rendered.size>600)rendered.delete(rendered.values().next().value);
      post({type:'rendered',id:message.id});
    },
  };
}
