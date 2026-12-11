import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WebSocket,{WebSocketServer} from 'ws';
import {Connector} from '../../connector/index.mjs';
import {connectorEndpoint} from '../conformance/connector-endpoint.mjs';

test('fixture bridge retains selected upstream while production refuses non-loopback WS',{timeout:5000},async t=>{
  const upstream=new WebSocketServer({host:'127.0.0.2',port:0});
  await once(upstream,'listening');
  t.after(()=>upstream.close());
  const endpoint={url:`ws://127.0.0.2:${upstream.address().port}`,token:'fixture-token'};
  assert.throws(()=>new Connector({servers:[{id:'reference',...endpoint}]}),/require wss/);
  const bridged=await connectorEndpoint(t,endpoint);
  assert.equal(new URL(bridged.url).hostname,'127.0.0.1');
  assert.equal(bridged.token,endpoint.token);
  const connector=new Connector({servers:[{id:'reference',...bridged}]});
  connector.stop();
  upstream.on('connection',s=>s.on('message',data=>s.send(data)));
  const client=new WebSocket(bridged.url);
  t.after(()=>client.terminate());
  await once(client,'open');
  const reply=once(client,'message');client.send('unchanged fixture frame');
  assert.equal((await reply)[0].toString(),'unchanged fixture frame');
  client.close();await once(client,'close');
});
