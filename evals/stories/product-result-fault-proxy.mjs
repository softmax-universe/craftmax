// Fixture-only downstream fault injection. Never invent an adapter receipt or
// change its ID/status: a real, outstanding mc.goto must supply the baseline.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket,WebSocketServer} from '../../driver/node_modules/ws/wrapper.mjs';
import {networkSocket} from '../../driver/src/transport.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
import {nativeInjectionProbes} from './product-injection-contract.mjs';
export const resultFaults=Object.freeze(['result.message','result.evidence.text','result.failed.blocked']);
export function mutatePendingResult(source,surface,original,pending){
 assert.equal(source.mode,'replan');assert.equal(source.stuck,false);
 assert.ok(resultFaults.includes(surface));
 assert.ok(pending&&pending.method==='mc.goto');
 assert.equal(original.id,pending.id,'exact outstanding request identity');
 assert.equal(validateMessage('to_runtime',original,{op:'mc.goto'}).ok,true,'valid actual Paper receipt');
 // A successful reached receipt is required here. The frozen source's
 // failed/blocked pairing is NON-native; do not synthesize a failed receipt.
 assert.equal(original.result.status,'done');assert.equal(original.result.code,'arrived');
 const probe=nativeInjectionProbes(source,{state:{params:{data:{pos:{}}}},result:original})
  .find(p=>p.surface===surface);
 assert.ok(probe);assert.equal(probe.frame.id,original.id);
 assert.equal(probe.frame.result.status,original.result.status);
 assert.equal(validateMessage('to_runtime',probe.frame,{op:'mc.goto'}).ok,false,'isolated native defect');
 return probe.frame;
}
export async function resultFaultProxy(endpoint){
 const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:1048576});
 const sockets=new Set(),sent=[],received=[],mutations=[],pending=new Map();let armed=null,fault;
 server.on('connection',client=>{
  const upstream=networkSocket(endpoint.url,{...endpoint.tls,maxPayload:1048576,autoPong:false}),queue=[];
  const fail=error=>{fault??=error;client.terminate();upstream.terminate();};
  for(const s of [client,upstream]){
   sockets.add(s);s.on('error',fail);
   s.on('close',()=>{sockets.delete(s);client.terminate();upstream.terminate();});
  }
  const up=(raw,binary)=>{try{
   const m=JSON.parse(String(raw));
   if(m.method!=='hello'){assert.ok(!pending.has(m.id));sent.push(m);pending.set(m.id,m);}
   upstream.send(raw,{binary});
  }catch(e){fail(e);}};
  client.on('message',(raw,binary)=>{if(upstream.readyState===WebSocket.CONNECTING)queue.push([raw,binary]);else if(upstream.readyState===WebSocket.OPEN)up(raw,binary);});
  upstream.on('open',()=>{for(const v of queue)up(...v);queue.length=0;});
  upstream.on('message',(raw,binary)=>{try{
   if(client.readyState!==WebSocket.OPEN)return;
   const original=JSON.parse(String(raw));received.push(original);
   const request=pending.get(original.id);
   if(armed&&request?.method==='mc.goto'&&original.result){
    const frame=mutatePendingResult(armed.source,armed.surface,original,request);
    mutations.push({sourceId:armed.source.sourceId,surface:armed.surface,request,original,frame});armed=null;
    pending.delete(original.id);client.send(JSON.stringify(frame));return;
   }
   if(request&&(original.result||original.error))pending.delete(original.id);
   client.send(raw,{binary});
  }catch(e){fail(e);}});
  for(const [s,t] of [[client,upstream],[upstream,client]]){
   s.on('ping',data=>{if(t.readyState===WebSocket.OPEN)t.ping(data);});
   s.on('pong',data=>{if(t.readyState===WebSocket.OPEN)t.pong(data);});
  }
 });
 await once(server,'listening');
 return {url:`ws://127.0.0.1:${server.address().port}`,sent,received,mutations,
  check(){if(fault)throw fault;},
  arm(source,surface){assert.equal(armed,null);assert.equal(pending.size,0);assert.ok(resultFaults.includes(surface));armed={source,surface};},
  async close(){for(const s of sockets)s.terminate();await new Promise(resolve=>server.close(resolve));}
 };
}
