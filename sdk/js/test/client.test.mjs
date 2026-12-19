import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {WebSocketServer} from 'ws';
import Ajv from 'ajv/dist/2020.js';
import {Connector,AgentSession,WireError} from '../src/index.mjs';
const fixture=name=>JSON.parse(readFileSync(new URL(`../spec/v0.1/examples/valid/${name}.json`,import.meta.url))).message;
async function peer(t, respond) {
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(server,'listening');
  t.after(async()=>{for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));});
  const frames=[];
  let socket;
  server.on('connection',ws=>{
    socket=ws;
    ws.on('message',bytes=>{
      const m=JSON.parse(bytes);frames.push(m);
      const reply=respond?.(m) ?? fixture(m.method==='hello'?'hello.result':'result.done.mc.query.inventory');
      reply.id=m.id;ws.send(JSON.stringify(reply));
    });
  });
  const connector=new Connector({url:`ws://127.0.0.1:${server.address().port}`,token:'fixture',pace:true});
  t.after(()=>connector.close());
  return {connector,frames,server,send:m=>socket.send(JSON.stringify(m))};
}
test('real SDK socket negotiates hello and operation-specific result without game dependencies',async t=>{
  const {connector,frames}=await peer(t);
  const hello=await connector.connect();assert.equal(hello.version,'0.1');
  assert.deepEqual(frames[0].params.extensions,['owner_snapshot_v1']);
  const response=await connector.act('mc.query','h_test',{what:'inventory'});
  assert.equal(response.result.status,'done');assert.ok(Array.isArray(response.result.evidence.inventory));
  assert.equal(connector.violations.length,0);assert.equal(frames.length,2);
  await assert.rejects(connector.open(),WireError);
});
test('SDK carries policy revision and never downgrades a refused evidence hello', async t => {
  const ok = await peer(t); await ok.connector.connect({policyRevision: 'sha-123'});
  assert.equal(ok.frames[0].params.policyRevision, 'sha-123');
  const denied = await peer(t, () => ({jsonrpc: '2.0', error: {code: -32602, message: 'Invalid params', data: {code: 'bad_args'}}}));
  await assert.rejects(denied.connector.connect({policyRevision: 'sha-123'}), /hello refused/);
  assert.equal(denied.frames.length, 1);
});
test('SDK retries strict legacy hello on the same loopback connection',async t=>{
  const schema=JSON.parse(readFileSync(new URL('../spec/v0.1/hello/params.json',import.meta.url)));
  delete schema.properties.extensions;
  const legacyHello=new Ajv().compile(schema);
  const {connector,frames,server}=await peer(t,m=>{
    if(m.method==='hello' && !legacyHello(m.params))
      return {jsonrpc:'2.0',error:{code:-32602,message:'Invalid params',data:{code:'bad_args'}}};
  });
  let connections=0;
  server.on('connection',()=>connections++);
  const hello=await connector.connect();
  assert.equal(hello.version,'0.1');
  assert.equal(hello.extensions,undefined);
  assert.ok(connector.pacer);
  assert.deepEqual(frames.map(m=>m.params),[
    {version:'0.1',token:'fixture',extensions:['owner_snapshot_v1']},
    {version:'0.1',token:'fixture'},
  ]);
  assert.notEqual(frames[0].id,frames[1].id);
  const response=await connector.act('mc.query','h_test',{what:'inventory'});
  assert.equal(response.result.status,'done');
  assert.equal(connections,1);
  assert.deepEqual(frames.map(m=>m.method),['hello','hello','mc.query']);
  assert.deepEqual(connector.violations,[]);
});

test('SDK can send a plain hello and does not retry authorization failures',async t=>{
  const plain=await peer(t);
  await plain.connector.connect({extensions:[]});
  assert.deepEqual(plain.frames.map(m=>m.params),[{version:'0.1',token:'fixture'}]);

  const denied=await peer(t,()=>({
    jsonrpc:'2.0',error:{code:-32001,message:'Unauthorized',data:{code:'unauthorized'}},
  }));
  await assert.rejects(denied.connector.connect(),/hello refused: Unauthorized/);
  assert.equal(denied.frames.length,1);
  assert.equal(denied.connector.pacer,null);
});

test('thin client suppresses every text surface through act, request and raw routes',async t=>{
  const {connector,frames}=await peer(t);await connector.connect();
  for(const op of ['mc.reply','menu.open','villager.say','villager.say_local']) {
    const args=fixture(`action.${op}`).params.args;
    await assert.rejects(connector.act(op,'h_test',args),/text_suppressed/);
    await assert.rejects(connector.request(op,{body:'h_test',deadline_s:10,args}),/text_suppressed/);
    await assert.rejects(connector.sendRaw({jsonrpc:'2.0',id:`raw-${op}`,method:op,params:{body:'h_test',deadline_s:10,args}}),/text_suppressed/);
  }
  assert.equal(frames.length,1,'suppressed text reached receiver');
});
test('session pumps wire events, selects body and retires request routing',async t=>{
  const {connector,send}=await peer(t);
  const session=await new AgentSession(connector,2).connect();t.after(()=>session.close());
  const appeared=fixture('event.body.appeared');send(appeared);
  const page=await session.events({op:'body.appeared',wait_s:2});
  assert.equal(page.events.length,1);assert.equal(session.body(),appeared.params.body);
  const result=await session.act('mc.query',undefined,{what:'inventory'});
  assert.equal(result.status,'done');assert.equal(connector.ops.size,1,'only hello routing should remain');
  const state=fixture('event.mc.state');state.params.body=appeared.params.body;
  send(state);send({...state,params:{...state.params,seq:state.params.seq+1}});
  await session.events({cursor:1,op:'mc.state',wait_s:2});
  await session.events({cursor:2,op:'mc.state',wait_s:2});
  assert.equal((await session.events()).truncated,true);
  const waiting=session.events({cursor:session.cursor,op:'mc.heard',wait_s:2});
  session.close();await assert.rejects(waiting,/closed/);
});
test('strict validation and disconnects reject pending reads; sessions never replay',async t=>{
  const {connector,send,frames}=await peer(t);await connector.connect();
  send({jsonrpc:'2.0',method:'not.an.event',params:{}});
  await assert.rejects(connector.next(m=>m.method==='not.an.event'),/off-spec/);
  connector.close();await connector.whenClosed();assert.equal(frames.length,1);
});
test('session close retains the first fault and reaches waiters after cleanup callbacks throw',async()=>{
  const fault=new Error('connector cleanup failed');
  const session=new AgentSession({close(){throw fault;}});
  session.listeners.add(()=>{throw new Error('diagnostic callback failed');});
  let notified=false;
  const waiting=session.events({wait_s:2});
  session.listeners.add(()=>{notified=true;});
  assert.doesNotThrow(()=>session.close());
  await assert.rejects(waiting,error=>error===fault);
  assert.equal(notified,true);
  assert.equal(session.closed,true);
  assert.throws(()=>session.check(),error=>error===fault);
});
