import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {startMcpHttp} from '../src/mcp-http.mjs';

const token='unit_test_bearer_not_a_real_secret_123456';
const done={status:'done',code:'dug',evidence:{}};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function setup(t,options={}) {
  const directory=await mkdtemp(join(tmpdir(),'mcp-http-'));
  const tokenFile=join(directory,'token');await writeFile(tokenFile,token,{mode:0o600});
  const calls=[];
  const session={helpers:new Map(),check(){},events:async()=>({events:[],cursor:0,truncated:false}),
    mcpFence(body){return {body,current:()=>true,act:async(op,args,deadline,admit)=>{
      if(options.before)await options.before();
      if(!admit())throw Error('admission refused');
      calls.push({op,body,args});
      return options.act?options.act():done;
    },stop:async()=>{calls.push({op:'mc.stop'});return options.stop?options.stop():{body,response:{result:{status:'done',code:'stopped'}}};}};}};
  const http=await startMcpHttp(session,{port:0,tokenFile,capacity:options.capacity??2});
  const url=`http://127.0.0.1:${http.address.port}/mcp`;
  const clients=[];
  t.after(async()=>{await Promise.all(clients.map(c=>c.close()));await http.close().catch(()=>{});await rm(directory,{recursive:true,force:true});});
  const headers=g=>({'authorization':`Bearer ${token}`,'x-craftmax-generation':String(g),'accept':'application/json, text/event-stream','content-type':'application/json'});
  const raw=(g,id=10,args={},extra={})=>fetch(url,{method:'POST',headers:{...headers(g),...extra},body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name:'mc_dig',arguments:{body:'h_unit',x:0,y:64,z:0,...args}}})});
  const client=async g=>{const c=new Client({name:'unit',version:'1'});clients.push(c);await c.connect(new StreamableHTTPClientTransport(new URL(url),{requestInit:{headers:headers(g)}}));return c;};
  return {http,url,headers,raw,client,calls,session,tokenFile};
}
const result=async response=>(await response.json()).result;
const until=async predicate=>{for(let i=0;i<400;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('condition timed out');};
const text=r=>r.content[0].text;

test('HTTP authentication and stale generations reject before any wire action',async t=>{
  const s=await setup(t);
  assert.equal((await fetch(s.url,{method:'POST'})).status,401);
  assert.equal((await fetch(s.url,{method:'POST',headers:{authorization:'Bearer wrong'}})).status,401);
  const client=await s.client(2);assert.ok((await client.listTools()).tools.length);
  const stale=await s.raw(1);assert.equal(stale.status,409);assert.deepEqual(await stale.json(),{error:'stale_generation'});
  assert.equal(s.calls.length,0);
  assert.equal((await s.raw(2,1,{}, {origin:'https://other.test'})).status,403);
  assert.equal((await s.raw('01')).status,400);
});

test('SDK HTTP retries share one result; changed args conflict; eviction never re-executes',async t=>{
  const gate=deferred();const s=await setup(t,{act:()=>gate.promise});
  const one=s.raw(1,10),two=s.raw(1,10);
  while(s.calls.length===0)await new Promise(r=>setTimeout(r,5));
  gate.resolve(done);
  assert.deepEqual(await result(await one),await result(await two));assert.equal(s.calls.length,1);
  assert.match(text(await result(await s.raw(1,10,{deadline_s:11}))),/operation_conflict/);
  await s.raw(1,11);await s.raw(1,12);
  assert.match(text(await result(await s.raw(1,10))),/operation_outcome_unknown/);
  assert.equal(s.calls.length,3);
});

test('higher generation cancels queued work before final admit and waits for confirmed stop',async t=>{
  const queued=deferred(),stop=deferred();const s=await setup(t,{before:()=>queued.promise,stop:()=>stop.promise});
  const old=s.raw(1,10);
  // Wait for the operation to enter the fence, not just the socket.
  while(!s.http.fence.holder?.active.size)await new Promise(r=>setTimeout(r,5));
  const next=s.raw(2,20);
  while(!s.calls.length)await new Promise(r=>setTimeout(r,5));
  assert.deepEqual(s.calls,[{op:'mc.stop'}]);
  queued.resolve();
  stop.resolve({body:'h_unit'});
  assert.match(text(await result(await old)),/operation_outcome_unknown/);
  assert.deepEqual((await result(await next)).structuredContent,done);
  assert.deepEqual(s.calls.map(c=>c.op),['mc.stop','mc.dig']);
});

test('unknown outcomes and capacity saturation fail closed',async t=>{
  const s=await setup(t,{act:()=>{throw Error('wire lost');},capacity:1});
  assert.match(text(await result(await s.raw(1,10))),/operation_outcome_unknown/);
  assert.match(text(await result(await s.raw(1,10))),/operation_outcome_unknown/);
  assert.match(text(await result(await s.raw(1,11))),/operation_capacity/);
  assert.equal(s.calls.length,1);
});

test('SDK cancellation notification on a separate POST stops the current request once',async t=>{
  const gate=deferred();const s=await setup(t,{act:()=>gate.promise});
  const pending=s.raw(1,10);
  await until(()=>s.calls.length===1);
  const cancel=()=>fetch(s.url,{method:'POST',headers:s.headers(1),body:JSON.stringify({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:10}})});
  assert.equal((await cancel()).status,202);
  await until(()=>s.calls.some(c=>c.op==='mc.stop'));
  await cancel();gate.resolve(done);
  assert.match(text(await result(await pending)),/operation_outcome_unknown/);
  assert.deepEqual(s.calls.map(c=>c.op),['mc.dig','mc.stop']);
});

test('aborted HTTP response cancels and never replays an uncertain effect',async t=>{
  const gate=deferred();const s=await setup(t,{act:()=>gate.promise});
  const controller=new AbortController();
  const pending=fetch(s.url,{method:'POST',headers:s.headers(1),signal:controller.signal,body:JSON.stringify({jsonrpc:'2.0',id:10,method:'tools/call',params:{name:'mc_dig',arguments:{body:'h_unit',x:0,y:64,z:0}}})});
  await until(()=>s.calls.length===1);controller.abort();await assert.rejects(pending);
  await until(()=>s.calls.some(c=>c.op==='mc.stop'));gate.resolve(done);
  assert.match(text(await result(await s.raw(1,10))),/operation_outcome_unknown/);
  assert.equal(s.calls.filter(c=>c.op==='mc.dig').length,1);
});

test('unconfirmed replacement Stop permanently denies all later generations',async t=>{
  const gate=deferred();const s=await setup(t,{act:()=>gate.promise,stop:()=>null});
  const old=s.raw(1,10);await until(()=>s.calls.length===1);
  const next=s.raw(2,20);await until(()=>s.calls.length===2);gate.resolve(done);
  assert.match(text(await result(await old)),/operation_outcome_unknown/);
  assert.match(text(await result(await next)),/stale_generation/);
  assert.equal((await s.raw(3,30)).status,409);
  assert.deepEqual(s.calls.map(c=>c.op),['mc.dig','mc.stop']);
});

test('persistent follow acknowledgement retains Stop custody until replacement',async t=>{
  const s=await setup(t);
  const response=await fetch(s.url,{method:'POST',headers:s.headers(1),body:JSON.stringify({jsonrpc:'2.0',id:10,method:'tools/call',params:{name:'mc_follow',arguments:{body:'h_unit',player:'p_owner',dist:3,seconds:10}}})});
  assert.ok(!(await result(response)).isError);
  await s.raw(2,20);
  assert.deepEqual(s.calls.map(c=>c.op),['mc.follow','mc.stop','mc.dig']);
});

test('explicit operation IDs decouple retries from JSON-RPC IDs and reject mismatched metadata',async t=>{
  const s=await setup(t);
  const a=await result(await s.raw(1,10,{}, {'x-craftmax-operation-id':'7'}));
  const b=await result(await s.raw(1,20,{}, {'x-craftmax-operation-id':'7'}));
  assert.deepEqual(a,b);assert.equal(s.calls.length,1);
  const metadata=await fetch(s.url,{method:'POST',headers:{...s.headers(1),'x-craftmax-operation-id':'7'},body:JSON.stringify({jsonrpc:'2.0',id:30,method:'tools/call',params:{name:'mc_dig',arguments:{body:'h_unit',x:0,y:64,z:0},_meta:{operation_id:8}}})});
  assert.match(text(await result(metadata)),/operation_conflict/);
  assert.match(text(await result(await s.raw(1,30,{}, {'x-craftmax-operation-id':'not-numeric'}))),/invalid_operation_id/);
});

test('public bind and malformed token files refuse startup',async t=>{
  const s=await setup(t);
  await assert.rejects(startMcpHttp(s.session,{host:'0.0.0.0',port:0,tokenFile:s.tokenFile}),/loopback/);
  await writeFile(s.tokenFile,'short');
  await assert.rejects(startMcpHttp(s.session,{port:0,tokenFile:s.tokenFile}),/token/);
});
