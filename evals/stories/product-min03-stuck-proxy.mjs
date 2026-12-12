// Eval-only downstream copies of actual native stuck. Never manufactures tasks,
// notification sequences, receipts or successful semantic replans.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket,WebSocketServer} from '../../driver/node_modules/ws/wrapper.mjs';
import {networkSocket} from '../../driver/src/transport.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
import {assertStateSource} from './product-state-ingress-contract.mjs';
export const min03StuckFaults=Object.freeze(['stuck.reason','stuck.code','stuck.message']);
export function mutateMin03Stuck(source,surface,original,pending){
 assertStateSource(source);assert.equal(source.stuck,true);
 assert.ok(min03StuckFaults.includes(surface));
 assert.equal(pending?.method,'mc.goto');assert.equal(original?.method,'mc.stuck');
 assert.equal(validateMessage('to_adapter',pending).ok,true,'actual valid issued request');
 assert.equal(validateMessage('to_runtime',original).ok,true,'actual valid native stuck baseline');
 assert.equal(original.params.body,pending.params.body,'same issued body');
 assert.equal(original.params.data.task,pending.id,'actually pending wire task, not logical ID');
 const frame=structuredClone(original);frame.params.data[surface.slice('stuck.'.length)]=source.input;
 assert.equal(validateMessage('to_runtime',frame).ok,false,'isolated native schema defect');
 return frame;
}
export async function min03StuckProxy(endpoint){
 const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:1048576});
 const sockets=new Set(),sent=[],received=[],mutations=[],pending=new Map();let armed=null,fault;
 server.on('connection',client=>{
  const upstream=networkSocket(endpoint.url,{...endpoint.tls,maxPayload:1048576,autoPong:false}),queue=[];
  const fail=error=>{fault??=error;client.terminate();upstream.terminate();};
  for(const socket of [client,upstream]){
   sockets.add(socket);socket.on('error',fail);
   socket.on('close',()=>{sockets.delete(socket);client.terminate();upstream.terminate();});
  }
  const up=(raw,binary)=>{try{
   const m=JSON.parse(String(raw));
   if(m.method!=='hello'){assert.ok(!pending.has(m.id));sent.push(m);pending.set(m.id,m);}
   upstream.send(raw,{binary});
  }catch(error){fail(error);}};
  client.on('message',(raw,binary)=>{if(upstream.readyState===WebSocket.CONNECTING)queue.push([raw,binary]);else if(upstream.readyState===WebSocket.OPEN)up(raw,binary);});
  upstream.on('open',()=>{for(const args of queue)up(...args);queue.length=0;});
  upstream.on('message',(raw,binary)=>{try{
   if(client.readyState!==WebSocket.OPEN)return;
   const original=JSON.parse(String(raw));received.push(original);
   if(armed&&original.method==='mc.stuck'){
    const request=pending.get(original.params.data.task);
    const frame=mutateMin03Stuck(armed.source,armed.surface,original,request);
    mutations.push({sourceId:armed.source.sourceId,surface:armed.surface,request,original,frame});
    armed=null;client.send(JSON.stringify(frame));return;
   }
   if(original.result||original.error)pending.delete(original.id);
   client.send(raw,{binary});
  }catch(error){fail(error);}});
  for(const [socket,target] of [[client,upstream],[upstream,client]]){
   socket.on('ping',data=>{if(target.readyState===WebSocket.OPEN)target.ping(data);});
   socket.on('pong',data=>{if(target.readyState===WebSocket.OPEN)target.pong(data);});
  }
 });
 await once(server,'listening');
 return {url:`ws://127.0.0.1:${server.address().port}`,sent,received,mutations,
  check(){if(fault)throw fault;},
  arm(source,surface){assertStateSource(source);assert.equal(source.stuck,true);assert.ok(min03StuckFaults.includes(surface));assert.equal(armed,null);assert.equal(pending.size,0);armed={source,surface};},
  async close(){for(const socket of sockets)socket.terminate();await new Promise(resolve=>server.close(resolve));}};
}
