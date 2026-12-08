// Collector cancellation must bound a private host even if its pending transport
// or material wait never settles. Closing fences continuations, not fake receipts.
export async function withTeamHost(host,signal,run){
 let abort;
 const cancelled=new Promise((_,reject)=>{abort=()=>{host.close();reject(signal.reason??Error('team collector aborted'));};});
 try{
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort();
  return await Promise.race([cancelled,Promise.resolve().then(()=>{signal.throwIfAborted();return run();})]);
 }finally{signal.removeEventListener('abort',abort);host.close();}
}
