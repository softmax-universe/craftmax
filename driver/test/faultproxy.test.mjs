import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { FaultProxy } from '../src/faultproxy.mjs';
import { rawConnect } from '../src/rawws.mjs';
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function rig(t,rules=[]) {
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(server,'listening');
  const received=[];
  server.on('connection',s=>{s.on('error',()=>{});s.on('message',(data,binary)=>{received.push(data.toString());s.send(data,{binary});});});
  const proxy=await new FaultProxy({upstream:`ws://127.0.0.1:${server.address().port}`,rules}).start();
  const client=new WebSocket(proxy.url), messages=[], receivedAt=[];
  client.on('message',d=>{messages.push(d.toString());receivedAt.push(performance.now());}); client.on('error',()=>{});
  await once(client,'open');
  t.after(async()=>{client.terminate();await proxy.close();for(const c of server.clients)c.terminate();await new Promise(r=>server.close(r));});
  const send=id=>client.send(JSON.stringify({method:'test',id}));
  const wait=async count=>{for(let i=0;i<200 && messages.length<count;i++)await sleep(5);assert.equal(messages.length,count);};
  return {proxy,client,messages,receivedAt,received,send,wait};
}
test('transparent proxy preserves text/binary payloads and invalid JSON',async t=>{
  const r=await rig(t);r.client.send('not JSON');r.client.send(Buffer.from([1,2,3]));await r.wait(2);
  assert.deepEqual(r.messages,['not JSON','\x01\x02\x03']);assert.deepEqual(r.proxy.events,[]);
});
test('nth selects message N, duplicate preserves order, rules reset for each connection',async t=>{
  const r=await rig(t,[{method:'test',nth:2,action:'duplicate'}]);r.send(1);r.send(2);r.send(3);await r.wait(4);
  assert.deepEqual(r.messages.map(JSON.parse).map(m=>m.id),[1,2,2,3]);
  const second=new WebSocket(r.proxy.url);await once(second,'open');second.send(JSON.stringify({method:'test',id:4}));await once(second,'message');second.close();
  assert.equal(r.proxy.events.length,1);
});
test('hold releases exact payloads and does not block unrelated traffic',async t=>{
  const r=await rig(t,[{direction:'down',id:1,action:'hold',key:'a'}]);r.send(1);r.send(2);await r.wait(1);
  assert.equal(JSON.parse(r.messages[0]).id,2);r.proxy.release('a');await r.wait(2);assert.equal(JSON.parse(r.messages[1]).id,1);
});
test('reorder swaps a pair, then passes subsequent notifications',async t=>{
  const r=await rig(t,[{direction:'down',action:'reorder'}]);r.send(1);r.send(2);r.send(3);await r.wait(3);
  assert.deepEqual(r.messages.map(JSON.parse).map(m=>m.id),[2,1,3]);
});
test('reorder nth starts the pair at that matching message, not at message one',async t=>{
  const r=await rig(t,[{direction:'down',action:'reorder',nth:3}]);
  for(let id=1;id<=5;id++)r.send(id);
  await r.wait(5);
  assert.deepEqual(r.messages.map(JSON.parse).map(m=>m.id),[1,2,4,3,5]);
});
test('shutdown terminates a silent peer even after its session was closed upstream',async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
  const proxy=await new FaultProxy({upstream:`ws://127.0.0.1:${server.address().port}`}).start();
  t.after(async()=>{await proxy.close();for(const c of server.clients)c.terminate();await new Promise(r=>server.close(r));});
  const connected=once(server,'connection');const raw=await rawConnect(proxy.url);
  t.after(()=>raw.sock.destroy());
  const [upstream]=await connected;upstream.close(4003,'replaced');
  for(let i=0;i<100 && !raw.closed;i++)await sleep(5);
  assert.equal(raw.closed?.code,4003);assert.equal(proxy.sessions.size,0);
  assert.equal(proxy.server.clients.size,1,'raw peer intentionally ignores the close handshake');
  await proxy.close();assert.equal(proxy.server.clients.size,0);
});
test('delay really waits and throttle spaces selected messages',async t=>{
  const r=await rig(t,[{direction:'down',id:1,action:'delay',ms:60},{direction:'down',id:2,repeat:true,action:'throttle',ms:60}]);
  const start=performance.now();r.send(1);await r.wait(1);assert.ok(r.receivedAt[0]-start>=55);
  r.send(2);r.send(2);await r.wait(3);
  // Measure in receive callbacks, not after polling has consumed the interval.
  assert.ok(r.receivedAt[2]-r.receivedAt[1]>=45);
});
for(const action of ['drop','truncate']) test(`${action} closes both transports without admitting the selected request`,async t=>{
  const r=await rig(t,[{method:'test',action,bytes:3}]);const closed=once(r.client,'close');r.send(1);await closed;await sleep(20);assert.deepEqual(r.received,[]);
});
test('closing clears holds and timers rather than sending into a later session',async t=>{
  const r=await rig(t,[{direction:'down',action:'delay',ms:1000,repeat:true}]);r.send(1);await sleep(30);await r.proxy.close();await sleep(20);assert.equal(r.proxy.sessions.size,0);assert.deepEqual(r.messages,[]);
});
