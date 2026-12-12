// Disposable downstream proxy only. Baselines are frames received from Paper;
// no synthetic notifications, sequence rewriting or product ingress shortcuts.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {WebSocket,WebSocketServer} from '../../driver/node_modules/ws/wrapper.mjs';
import {networkSocket} from '../../driver/src/transport.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
import {assertCapturedState,mutateCapturedState,stateIngressFaults} from './product-state-ingress-contract.mjs';
export async function stateIngressProxy(endpoint){
 const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:1048576});
 const sockets=new Set(),sent=[],received=[],controls=[],mutations=[];
 let active,armed=null,fault;
 server.on('connection',client=>{
  const upstream=networkSocket(endpoint.url,{...endpoint.tls,maxPayload:1048576,autoPong:false}),queue=[];
  const connection={id:randomUUID(),hello:null,bodies:new Map(),binding:null};
  assert.equal(active,undefined,'one fresh connection per independent defect');active=connection;
  const fail=error=>{fault??=error;client.terminate();upstream.terminate();};
  for(const s of [client,upstream]){
   sockets.add(s);s.on('error',fail);
   s.on('close',()=>{sockets.delete(s);connection.binding=null;client.terminate();upstream.terminate();});
  }
  const up=(raw,binary)=>{try{
   const m=JSON.parse(String(raw));if(m.method!=='hello')sent.push(m);
   upstream.send(raw,{binary});
  }catch(e){fail(e);}};
  client.on('message',(raw,binary)=>{if(upstream.readyState===WebSocket.CONNECTING)queue.push([raw,binary]);else if(upstream.readyState===WebSocket.OPEN)up(raw,binary);});
  upstream.on('open',()=>{for(const v of queue)up(...v);queue.length=0;});
  upstream.on('message',(raw,binary)=>{try{
   if(client.readyState!==WebSocket.OPEN)return;
   const original=JSON.parse(String(raw));received.push(original);
   if(original.result?.session){
    assert.equal(validateMessage('to_runtime',original,{op:'hello'}).ok,true);
    connection.hello=original.result;
   }
   if(original.method==='body.appeared'){
    assert.equal(validateMessage('to_runtime',original).ok,true);
    connection.bodies.set(original.params.body,original);
    if(connection.binding?.body===original.params.body)connection.binding=null;
   }
   if(['body.gone','body.departed','body.stopped'].includes(original.method)
      &&connection.binding?.body===original.params.body)connection.binding=null;
   if(original.method==='mc.heard'&&connection.binding?.owner===original.params.data.player
      &&connection.binding.dataClass!==original.params.data.data_class)connection.binding=null;
   const custody=connection.binding;
   if(original.method==='mc.state'&&custody?.body===original.params.body){
    const capture={original:structuredClone(original),custody};
    assertCapturedState(capture,custody);
    if(armed){
     assert.equal(armed.custody,custody,'armed host still owns this actual frame');
     const frame=mutateCapturedState(armed.source,armed.surface,capture,custody);
     mutations.push({...armed,original:capture.original,frame});armed=null;
     client.send(JSON.stringify(frame));return;
    }
    controls.push(capture);
   }
   client.send(raw,{binary});
  }catch(e){fail(e);}});
  for(const [s,t] of [[client,upstream],[upstream,client]]){
   s.on('ping',data=>{if(t.readyState===WebSocket.OPEN)t.ping(data);});
   s.on('pong',data=>{if(t.readyState===WebSocket.OPEN)t.pong(data);});
  }
 });
 await once(server,'listening');
 return {url:`ws://127.0.0.1:${server.address().port}`,sent,received,controls,mutations,
  check(){if(fault)throw fault;},
  bind(body,host,dataClass){
   assert.ok(active?.hello);assert.equal(active.binding,null);
   const appeared=active.bodies.get(body);assert.ok(appeared);
   const owner=appeared.params.data.owner;
   assert.equal(owner.online,true);assert.equal(owner.data_class,dataClass);
   assert.ok(owner.stop_epoch);
   const custody=Object.freeze({connection:active.id,session:active.hello.session,body,
    owner:owner.player,dataClass,stopEpoch:owner.stop_epoch,host});
   active.binding=custody;return custody;
  },
  arm(source,surface,custody){
   assert.equal(armed,null);assert.equal(active.binding,custody);
   assert.ok(stateIngressFaults.includes(surface));
   assert.ok(controls.some(c=>c.custody===custody),'unmodified same-custody control required');
   armed={source:structuredClone(source),surface,custody};
  },
  async close(){for(const s of sockets)s.terminate();await new Promise(resolve=>server.close(resolve));}
 };
}
