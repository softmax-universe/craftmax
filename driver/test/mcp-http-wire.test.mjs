import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {AgentSession} from '../src/agent-session.mjs';
import {startMcpHttp} from '../src/mcp-http.mjs';
const example=async n=>JSON.parse(await readFile(new URL(`../../spec/v0.1/examples/valid/${n}.json`,import.meta.url))).message;
const until=async fn=>{for(let i=0;i<400;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('wire condition timed out');};

test('HTTP uses real AgentSession final admission, one adapter writer and generation-pinned Stop',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'mcp-wire-'));
  const token='synthetic_http_fixture_token_123456789';
  const tokenFile=join(directory,'token');await writeFile(tokenFile,token,{mode:0o600});
  const adapter=new WebSocketServer({host:'127.0.0.1',port:0});await once(adapter,'listening');
  const hello=await example('hello.result'), appeared=await example('event.body.appeared'), state=await example('event.mc.state');
  const dig=await example('result.done.mc.dig'),stop=await example('result.done.mc.stop');
  const frames=[];let socket,seq=0,connections=0;
  const send=m=>{m=structuredClone(m);m.params.seq=++seq;m.params.at=Date.now();socket.send(JSON.stringify(m));};
  adapter.on('connection',ws=>{socket=ws;connections++;ws.on('message',data=>{
    const m=JSON.parse(data);
    if(m.method==='hello') {ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:hello.result}));send(appeared);send(state);return;}
    frames.push(m);
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:(m.method==='mc.stop'?stop:dig).result}));
  });});
  const session=new AgentSession(undefined,1000,{endpoint:{url:`ws://127.0.0.1:${adapter.address().port}`,token:'synthetic_adapter_fixture'}});
  let http;
  t.after(async()=>{await http?.close().catch(()=>{});session.close();for(const ws of adapter.clients)ws.terminate();await new Promise(r=>adapter.close(r));await rm(directory,{recursive:true,force:true});});
  await session.connect();await until(()=>session.helpers.size===1);
  http=await startMcpHttp(session,{port:0,tokenFile});
  const url=`http://127.0.0.1:${http.address.port}/mcp`,body=session.body();
  const request=(generation,id,args={})=>fetch(url,{method:'POST',headers:{authorization:`Bearer ${token}`,'x-craftmax-generation':String(generation),accept:'application/json, text/event-stream','content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name:'mc_dig',arguments:{body,x:0,y:64,z:0,...args}}})});
  assert.equal((await fetch(url,{method:'POST'})).status,401);assert.equal(frames.length,0);
  const first=await (await request(2,10)).json();assert.ok(first.result.structuredContent,JSON.stringify(first));assert.equal(first.result.structuredContent.code,'broken');
  assert.deepEqual(await (await request(2,10)).json(),first);assert.equal(frames.length,1);
  assert.equal((await request(1,20)).status,409);assert.equal(frames.length,1);
  // Hold the real Connector pacer, replace the holder while its action is queued.
  session.connector.pacer.lastConnection=performance.now()+10000;
  const queued=request(2,11);await until(()=>http.fence.holder.active.size===1);
  const replacement=request(3,20);
  await until(()=>http.fence.generation===3);
  session.connector.pacer.lastConnection=0;
  assert.match((await (await queued).json()).result.content[0].text,/operation_outcome_unknown/);
  assert.equal((await (await replacement).json()).result.structuredContent.code,'broken');
  assert.deepEqual(frames.map(m=>m.method),['mc.dig','mc.stop','mc.dig']);
  assert.equal(connections,1);
  // A body ABA invalidates a captured pin even though its public ID is reused.
  const pin=session.mcpFence(body);send(appeared);await until(()=>!pin.current());
  const before=frames.length;await assert.rejects(pin.act('mc.dig',{x:0,y:64,z:0},10,()=>true));assert.equal(frames.length,before);
  assert.equal(await pin.stop(),undefined);assert.equal(frames.length,before);
});
