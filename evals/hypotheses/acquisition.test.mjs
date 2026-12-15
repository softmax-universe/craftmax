import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {Connector} from '../../driver/test-support/fixture-client.mjs';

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
