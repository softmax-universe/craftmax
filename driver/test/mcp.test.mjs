import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ajv2020Module from 'ajv/dist/2020.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { actionTools, createMcpServer } from '../src/mcp.mjs';
import { AgentSession } from '../src/agent-session.mjs';
import { actionSchema, opNames, validateParams } from '../src/schema.mjs';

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

const previewAuthoring = [
  {op:'show',source:{x:0,y:78,z:0},revision:'draft_1',placements:[{x:1,y:78,z:0,block:'minecraft:stone'}]},
  {op:'begin',source:{x:0,y:78,z:0},revision:'draft_1',count:4096},
  {op:'append',upload:'upload_1',offset:0,placements:[{x:1,y:78,z:0,block:'minecraft:stone'}]},
  {op:'commit',upload:'upload_1'},
  {op:'status',cursor:64},
];
const previewCustody = [
  {op:'consume',approval:'owner_approval',digest:'a'.repeat(64)},
  {op:'check',lease:'host_lease',digest:'a'.repeat(64)},
  {op:'cancel'}, {op:'cancel',upload:'upload_1'},
  {op:'cancel',approval:'owner_approval',lease:'host_lease'},
];

test('MCP preview discovery exposes only authoring/read operations without changing wire custody schemas',()=>{
  const wireBefore=JSON.stringify(actionSchema('mc.preview'));
  const schema=actionTools().find(t=>t.name==='mc_preview').inputSchema;
  const allowed=['show','begin','append','commit','status'];
  assert.deepEqual(schema.properties.op.enum,allowed);
  assert.deepEqual(schema.oneOf.map(branch=>branch.properties.op.const),allowed);
  for(const key of ['approval','digest','lease'])assert.equal(schema.properties[key],undefined);
  const validate=new Ajv({strict:false}).compile(schema);
  for(const args of previewAuthoring){
    assert.ok(validate(args),JSON.stringify(validate.errors));
    assert.ok(validate({...args,body,deadline_s:60}),JSON.stringify(validate.errors));
  }
  for(const args of previewCustody){
    assert.equal(validate(args),false,`${args.op} is trusted-host only`);
    assert.ok(validateParams('mc.preview',{body,deadline_s:10,args}).ok,'wire custody path remains valid');
  }
  for(const args of [
    {...previewAuthoring[0],placements:[]}, {...previewAuthoring[1],count:4097},
    {...previewAuthoring[2],offset:-1}, {op:'commit'}, {op:'status',cursor:4097},
    {op:'status',lease:'host_lease'}, {...previewAuthoring[0],extra:true},
  ])assert.equal(validate(args),false,'authoring constraints remain strict');
  assert.equal(JSON.stringify(actionSchema('mc.preview')),wireBefore,'projection must not mutate trusted wire schema');
});

test('MCP directly rejects preview custody operations before session.act, while authoring still dispatches',async t=>{
  const session=fakeSession(), calls=[];
  const act=session.act.bind(session);
  session.act=async(...args)=>{calls.push(args);return act(...args);};
  const client=await clientFor(t,session);
  // Deliberately skip listTools: discovery restrictions alone are insufficient.
  for(const args of [...previewCustody,{}, {op:null}, {op:7}, {op:['status']}, {op:{}}]){
    const response=await client.callTool({name:'mc_preview',arguments:{...args,body}});
    assert.equal(response.isError,true);
    assert.match(response.content[0].text,/not available to model-facing tools/);
  }
  assert.equal(calls.length,0,'custody requests must not reach session.act');
  assert.equal(session.connector.last,undefined,'custody requests must not reach connector');
  const list=await client.listTools();
  assert.deepEqual(list.tools.find(tool=>tool.name==='mc_preview').inputSchema.properties.op.enum,
    ['show','begin','append','commit','status']);
  for(const args of previewAuthoring){
    const response=await client.callTool({name:'mc_preview',arguments:{...args,body,deadline_s:20}});
    assert.ok(!response.isError,JSON.stringify(response));
    assert.equal(response.structuredContent.code,'not_in_claim');
    assert.deepEqual(calls.at(-1),['mc.preview',body,args,20]);
  }
  assert.equal(calls.length,previewAuthoring.length);
  // Trusted callers retain direct session/connector custody access.
  for(const args of previewCustody){
    await session.act('mc.preview',body,args,10);
    assert.deepEqual(session.connector.last.args,args);
  }
});

test('MCP never advertises or dispatches model Stop custody; trusted wire callers retain it',async t=>{
  const before=structuredClone(actionSchema('mc.stop'));
  const schema=actionTools().find(tool=>tool.name==='mc_stop').inputSchema;
  assert.equal(schema.properties.owner_stop_epoch,undefined);
  assert.deepEqual(actionSchema('mc.stop'),before);
  const session=fakeSession(),client=await clientFor(t,session);
  for(const epoch of ['epoch-1','',null]) {
    const response=await client.callTool({name:'mc_stop',arguments:{body,owner_stop_epoch:epoch}});
    assert.equal(response.isError,true);
    assert.equal(session.connector.last,undefined);
  }
  assert.ok(!(await client.callTool({name:'mc_stop',arguments:{body}})).isError);
  assert.deepEqual(session.connector.last.args,{});
  await session.act('mc.stop',body,{owner_stop_epoch:'epoch-1'},10);
  assert.deepEqual(session.connector.last.args,{owner_stop_epoch:'epoch-1'});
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
