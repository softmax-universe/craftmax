import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {Connector} from '../index.mjs';
import {until} from './endpoint.mjs';
const limits=JSON.parse(readFileSync(new URL('../../spec/v0.1/reference-limits.json',import.meta.url)));
for(const worldIdentity of [false,true])for(const legacy of [false,true])test(`Connector negotiates pose and bounds same-socket fallback legacy=${legacy} worldIdentity=${worldIdentity}`,async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
  const received=[];let connections=0;
  server.on('connection',ws=>{connections++;ws.on('message',raw=>{
    const m=JSON.parse(raw);received.push(m);
    assert.equal(m.method,'hello');
    if(legacy&&m.params.extensions)ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32602,message:'unknown hello property',data:{code:'bad_args'}}}));
    else ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{version:'0.1',server:'fixture',limits:{...limits,deadline_s_max:60,scan_radius_max:16,reply_chars:{minor:120,adult:300}},...(!legacy?{extensions:['owner_snapshot_v1']}: {})}}));
  });});
  const c=new Connector({worldIdentity,servers:[{id:'fixture',url:`ws://127.0.0.1:${server.address().port}`,token:'test-only'}]});
  t.after(async()=>{c.stop();for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));});
  c.start();await until(()=>c.servers.get('fixture').ready);
  assert.equal(connections,1);assert.equal(received.length,legacy?2:1);
  assert.deepEqual(received[0].params.extensions,worldIdentity?['owner_snapshot_v1','world_identity_v1']:['owner_snapshot_v1']);
  if(legacy){assert.equal(Object.hasOwn(received[1].params,'extensions'),false);assert.notEqual(received[0].id,received[1].id);}
  assert.equal(c.health()[0].pending,0);
});
