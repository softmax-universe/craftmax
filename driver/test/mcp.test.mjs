import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ajv2020Module from 'ajv/dist/2020.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { actionTools, createMcpServer } from '../src/mcp.mjs';
import { AgentSession } from '../src/agent-session.mjs';
import { opNames, validateParams } from '../src/schema.mjs';

const Ajv = Ajv2020Module.default ?? Ajv2020Module;
const body = 'h_unit';
const appeared = (id = body) => ({ jsonrpc: '2.0', method: 'body.appeared', params: { body: id, data: { capabilities: { ops: opNames() } } } });
function fakeSession() {
  const connector = { close() {}, ops: new Map(), async act(op, id, args, options) {
    connector.last = { op, id, args, options };
    return { id: '1', result: { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} } };
  } };
  const session = new AgentSession(connector);
  session.observe(appeared());
  return session;
}
async function clientFor(t, session) {
  const server = createMcpServer(session);
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); await client.connect(b);
  t.after(async () => { session.close(); await client.close(); await server.close(); });
  return client;
}

test('MCP tools are generated for every action, fully inline, and retain wire argument constraints', () => {
  const tools = actionTools();
  assert.deepEqual(tools.map(t => t.name), opNames().map(n => n.replaceAll('.', '_')));
  assert.ok(!JSON.stringify(tools).includes('$ref'));
  const ajv = new Ajv({ strict: false });
  const goto = ajv.compile(tools.find(t => t.name === 'mc_goto').inputSchema);
  for (const input of [{}, {r:2}, {x:1,y:2,z:3}, {player:'p_owner'}, {x:1,y:2,z:3,r:8,body,deadline_s:60}]) {
    assert.ok(goto(input), ajv.errorsText(goto.errors));
    const {body: id=body,deadline_s=10,...args}=input;
    assert.ok(validateParams('mc.goto',{body:id,deadline_s,args}).ok);
  }
  for (const input of [{x:1,y:2}, {x:1.5,y:2,z:3}, {x:1,y:2,z:3,player:'p_owner'},
    {player:'p_owner',extra:1}, {player:'p_owner',deadline_s:61}, {player:'p_owner',body:'bad'}]) assert.equal(goto(input),false);
  // No hard-coded action table: a new schema immediately projects to a tool.
  const source = { $id: 'https://example.test/action', description: 'future', properties: {
    args: { type:'object',properties:{value:{type:'integer'}},required:['value'],additionalProperties:false },
    body:{type:'string'},deadline_s:{type:'integer'} } };
  assert.equal(actionTools(['mc.future'], () => source)[0].name,'mc_future');
});

test('MCP projects strict merchant list/buy branches with optional envelope fields',()=>{
 const validate=new Ajv({strict:false}).compile(actionTools().find(t=>t.name==='mc_trade').inputSchema);
 const expected={index:0,give:[{item:'minecraft:emerald',count:2}],get:{item:'minecraft:bread',count:3},remaining:10};
 for(const input of [{mode:'list'},{mode:'list',body,deadline_s:10},{mode:'buy',index:0,times:1,expected,body,deadline_s:10}])assert(validate(input),JSON.stringify(validate.errors));
 for(const input of [{mode:'list',index:0},{mode:'buy',index:0,times:2,expected},{mode:'buy',index:0,times:1},{mode:'list',extra:true}])assert.equal(validate(input),false);
});

test('MCP calls validate locally, select the sole helper, preserve refusals and require explicit body for ambiguity', async t => {
  const session=fakeSession(),client=await clientFor(t,session);
  const list=await client.listTools(); assert.equal(list.tools.length,opNames().length+2);
  const response=await client.callTool({name:'mc_dig',arguments:{x:1,y:2,z:3,expectedBlock:'minecraft:dirt'}});
  assert.ok(!response.isError); assert.equal(response.structuredContent.code,'not_in_claim');
  assert.match(session.connector.last.options.id,/^session-act-[0-9a-f-]{36}$/);
  assert.deepEqual(session.connector.last,{op:'mc.dig',id:body,args:{x:1,y:2,z:3,expectedBlock:'minecraft:dirt'},options:{deadline_s:10,id:session.connector.last.options.id}});
  assert.equal((await client.callTool({name:'mc_stop',arguments:{extra:1}})).isError,true);
  session.observe(appeared('h_second'));
  assert.equal((await client.callTool({name:'mc_stop',arguments:{}})).isError,true);
  assert.ok(!(await client.callTool({name:'mc_stop',arguments:{body}})).isError);
  session.observe({method:'mc.state',params:{body,data:{task:null}}});
  assert.equal((await client.callTool({name:'helpers',arguments:{}})).structuredContent.helpers[0].state.task,null);
  session.observe({method:'body.gone',params:{body}});
  assert.equal(session.helpers.size,1);
});

test('event ring has stable cursors, filtered long polling, overflow reporting and prompt shutdown', async () => {
  const session=new AgentSession({close(){}},3);
  for (let i=0;i<5;i++) session.observe({method:'mc.state',params:{body,data:{i}}});
  let result=await session.events();
  assert.deepEqual(result.events.map(e=>e.cursor),[3,4,5]); assert.equal(result.truncated,true);
  const pending=session.events({cursor:5,op:'mc.heard',wait_s:1});
  session.observe({method:'mc.state',params:{body,data:{}}});
  session.observe({method:'mc.heard',params:{body,data:{text:'hello'}}});
  result=await pending; assert.equal(result.events.length,1);assert.equal(result.cursor,7);
  result=await session.events({cursor:7,wait_s:0.01});assert.equal(result.events.length,0);
  assert.equal(session.listeners.size,0);
  const waiting=session.events({cursor:7,wait_s:60});
  session.close();await assert.rejects(waiting,/closed/); assert.equal(session.listeners.size,0);
});

test('adapter event pump drains notifications without stealing action results; disconnect fails closed', async () => {
  let close;
  const connector={ops:new Map(),connect:async()=>{},close(){close?.(new Error('closed'));},next:async()=>{
    if (!connector.sent) {connector.sent=true;return appeared();}
    return new Promise((resolve,reject)=>{close=reject;});
  }};
  const session=await new AgentSession(connector).connect();
  await session.events({op:'body.appeared',wait_s:1});
  assert.equal(session.helpers.size,1);
  close(new Error('adapter disconnected'));
  await session.pump;
  assert.throws(()=>session.check(),/disconnected/);
});
