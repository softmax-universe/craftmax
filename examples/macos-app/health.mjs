export const STALE_MS=15_000;

export function health({
  adapterConnected=false,runtimeReady=false,stream={status:'none'},binding={ownerOk:false,helperOk:false},
  commandPath=null,failed=null,now=0,listening=false,
}={}) {
  if(failed)return {state:'failed',retry:true,detail:String(failed),listening};
  if(commandPath?.admitted && !commandPath.rendered) {
    return {state:'disconnected',retry:true,detail:'Command admitted but not rendered in Flightdeck (delivery acknowledgement missing).',listening};
  }
  const last=stream.lastEventAt??stream.snapshotAt??0;
  if(stream.status==='lost' || (stream.status==='snapshot' && now-last>STALE_MS)) {
    return {state:'stale',retry:true,detail:'UI event stream is stale; retry reconnects without replaying commands.',listening};
  }
  const bound=adapterConnected && runtimeReady && binding.ownerOk && binding.helperOk && stream.status==='snapshot';
  if(bound)return {state:'ready',retry:false,detail:'Adapter, runtime, UI stream and owner/helper binding verified.',listening};
  if(stream.status==='none' && !adapterConnected && !runtimeReady) {
    return {state:'starting',retry:false,detail:'Starting CraftMax workspace…',listening};
  }
  return {state:'disconnected',retry:true,detail:'Workspace disconnected; a listening port is not Ready.',listening};
}
