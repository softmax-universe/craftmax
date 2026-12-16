// Headless invite/stay seam. The offline port is a loopback-only stand-in,
// not an authenticated Softmax/AIDE session or a production owner link.
import http from 'node:http';
export async function startOfflineInvite({cogentFactory,cogentOptions,record=()=>{}}) {
  let cogent;
  const server=http.createServer(async(req,res)=>{
    if (req.method!=='POST' || req.url!=='/invite') {res.writeHead(404).end();return;}
    try {
      let body='';for await(const chunk of req) {body+=chunk;if(body.length>4096)throw 0;}
      const input=JSON.parse(body);
      if (input.stay!==true || typeof input.message!=='string' || cogent) throw 0;
      cogent=await cogentFactory(cogentOptions);
      record('invited',{workspace_id:'offline-tutorial',stay:input.stay,message:input.message});
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({workspace_id:'offline-tutorial'}));
    } catch {res.writeHead(400).end();}
  });
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
  const stop=async()=>{
    try {await cogent?.stop();} finally {await new Promise(ok=>server.close(ok));}
  };
  try {
    const response=await fetch(`http://127.0.0.1:${server.address().port}/invite`,{
      method:'POST',body:JSON.stringify({message:'Join the private Minecraft server and help Pilot.',stay:true}),
      signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('offline invitation refused');
    const {workspace_id}=await response.json();
    return {workspaceId:workspace_id,act:task=>cogent.act(task),stop};
  } catch (error) {await stop();throw error;}
}
