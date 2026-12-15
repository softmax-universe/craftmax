import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {Connector} from '../../driver/test-support/fixture-client.mjs';
import {createRequire} from 'node:module';
import {ownedWebSocket} from './test/acquisition.mjs';
import {FixtureLifetime} from './test/lifecycle.mjs';
const {WebSocketServer}=createRequire(new URL('../../driver/package.json',import.meta.url))('ws');

test('failed hello releases unassigned connector through early socket custody',async()=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await new Promise(resolve=>server.once('listening',resolve));
  const lifetime=new FixtureLifetime();
  server.on('connection',socket=>socket.on('message',data=>{
    const request=JSON.parse(String(data));
    socket.send(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:'fixture refusal'}}));
  }));
  let c;
  try {
    // Same assignment ordering as shared connector(): rejection skips assignment.
    const acquire=async()=>{
      const pending=new Connector({url:`ws://127.0.0.1:${server.address().port}`,strict:false,
        WebSocket:ownedWebSocket(lifetime),tls:{handshakeTimeout:30}});
      await pending.connect();return pending;
    };
    await assert.rejects(async()=>{c=await acquire();},/hello refused/);
    assert.equal(c,undefined);
    assert.equal(server.clients.size,1,'negative control: socket is still open before lifetime closes');
    await lifetime.close();
    for(let i=0;i<100 && server.clients.size;i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(server.clients.size,0,'partial acquisition must not leak the connector');
  } finally {
    await lifetime.close();for(const socket of server.clients) socket.terminate();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('silent owned loopback upgrade times out and releases pending socket',async()=>{
  const sockets=new Set();
  const server=createServer(socket=>{
    sockets.add(socket);socket.on('data',()=>{});socket.on('close',()=>sockets.delete(socket));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const c=new Connector({url:`ws://127.0.0.1:${server.address().port}`,tls:{handshakeTimeout:30}});
  try {
    await assert.rejects(c.open(),/cannot connect/);
    for(let i=0;i<100 && sockets.size;i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(sockets.size,0,'timed-out upgrade must release its socket');
  } finally {
    c.close();for(const socket of sockets) socket.destroy();
    await new Promise(resolve=>server.close(resolve));
  }
});
