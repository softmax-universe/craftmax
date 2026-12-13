// Fixture-only fault boundary. The one synthetic drop is NOT a Paper moderator
// measurement. Never imported by product code; all other frames pass unchanged.
import {WebSocket,WebSocketServer} from '../../driver/node_modules/ws/wrapper.mjs';
import {once} from 'node:events';
import {networkSocket} from '../../driver/src/transport.mjs';
export async function injectedTextDrop({url,tls,text}){
 const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:1048576});
 const sockets=new Set(),events=[];let injected=false;
 server.on('connection',client=>{
  const upstream=networkSocket(url,{...tls,maxPayload:1048576,autoPong:false});
  for(const s of [client,upstream]){sockets.add(s);s.on('error',()=>{client.terminate();upstream.terminate();});s.on('close',()=>{sockets.delete(s);client.terminate();upstream.terminate();});}
  const queue=[];
  const up=(raw,binary)=>{
   const m=JSON.parse(String(raw));
   if(!injected&&m.method==='mc.reply'&&m.params.args.text===text){
    injected=true;events.push({kind:'injected-not-server',id:m.id,text});
    client.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'moderation_dropped',note:'',evidence:{}}}));return;
   }
   if(m.method==='mc.reply')events.push({kind:'forwarded',id:m.id,text:m.params.args.text});
   upstream.send(raw,{binary});
  };
  client.on('message',(raw,binary)=>{if(upstream.readyState===WebSocket.CONNECTING)queue.push([raw,binary]);else if(upstream.readyState===WebSocket.OPEN)up(raw,binary);});
  upstream.on('open',()=>{for(const v of queue)up(...v);queue.length=0;});
  upstream.on('message',(raw,binary)=>{if(client.readyState===WebSocket.OPEN)client.send(raw,{binary});});
  for(const [s,t] of [[client,upstream],[upstream,client]]){s.on('ping',data=>{if(t.readyState===WebSocket.OPEN)t.ping(data);});s.on('pong',data=>{if(t.readyState===WebSocket.OPEN)t.pong(data);});}
 });
 await once(server,'listening');
 return {url:`ws://127.0.0.1:${server.address().port}`,events,async close(){for(const s of sockets)s.terminate();await new Promise(resolve=>server.close(resolve));}};
}
