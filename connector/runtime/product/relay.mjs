// Single-use, loopback-only AIDE 2 relay. No backend/frontend replacement.
import {WebSocketServer} from 'ws';
import {randomUUID} from 'node:crypto';
import {AIDE_VERSION,AIDE_SUBPROTOCOL,AIDE_PATH} from '../../aide2.mjs';
export function productRelay(server, workspace, token, fail) {
 const sockets=new WebSocketServer({server,maxPayload:1048576,perMessageDeflate:false});
 let backend,frontend,frontId,closing=false;
 const prefix=`/v2/workspaces/${workspace}/${AIDE_PATH}/`;
 sockets.on('connection',(ws,req)=>{
  if(req.url===`/v2/workspaces/${workspace}/connection`){
   if(req.headers.authorization!==`Bearer ${token}`)ws.close(1008);
   return;
  }
  const side=req.url===prefix+'backend'?'backend':req.url===prefix+'frontend'?'frontend':null;
  if(!side||ws.protocol!==AIDE_SUBPROTOCOL){ws.close(1008);return;}
  let authenticated=false;
  const timeout=setTimeout(()=>ws.close(1008),5000);
  ws.on('message',data=>{try{
   const frame=JSON.parse(data);
   if(!authenticated){
    if(frame.auth?.token!==token||Object.keys(frame).length!==1)throw Error('authentication');
    if(side==='backend'){if(backend)throw Error('backend replacement');backend=ws;}
    else {if(frontend||!backend)throw Error('frontend replacement');frontend=ws;frontId=randomUUID();}
    authenticated=true;clearTimeout(timeout);
    ws.send(JSON.stringify({binding:{backend_id:workspace,version:AIDE_VERSION,max_message_bytes:1048576}}));
    if(side==='frontend')ws.send(JSON.stringify({jsonrpc:'2.0',id:randomUUID(),method:'aide.presence',params:{present:true}}));
    return;
   }
   const target=side==='frontend'?backend:frontend;
   if(!target||target.bufferedAmount>1048576)throw Error('relay unavailable');
   if(side==='backend'&&frame.frontend_id!==frontId)throw Error('foreign frontend');
   target.send(JSON.stringify(side==='frontend'?{frontend_id:frontId,message:frame}:frame.message));
  }catch{fail(Error('product relay protocol failed'));ws.close(1008);}});
  ws.on('error',()=>{if(!closing)fail(Error('product relay failed'));});
  ws.on('close',()=>{clearTimeout(timeout);if(authenticated&&!closing)fail(Error('product relay lost'));});
 });
 return {get ready(){return !!backend;},get frontend(){return frontId;},close(){closing=true;for(const ws of sockets.clients)ws.terminate();sockets.close();}};
}
