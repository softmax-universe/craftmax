// Actual stdio MCP process -> actual adapter; owner and RCON are independent observers.
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fixture, agree, until } from './fixture.mjs';
import { blockViews, setBlock, handViews } from './blocks-fixture.mjs';
import { opNames } from '../src/schema.mjs';

async function mcp(t) {
  const f=await fixture(t);
  f.c.close(); await f.c.whenClosed();
  const client=new Client({name:'three-view-test',version:'1'});
  const transport=new StdioClientTransport({command:process.execPath,
    args:[fileURLToPath(new URL('../bin/craftmax-mcp.mjs',import.meta.url))],env:process.env,stderr:'pipe'});
  t.after(async()=>{await client.close();});
  await client.connect(transport);
  const call=async(name,args={})=>{
    const response=await client.callTool({name,arguments:args},undefined,{timeout:70000});
    assert.ok(!response.isError,JSON.stringify(response));
    return response.structuredContent;
  };
  await call('events',{op:'body.appeared',wait_s:5});
  assert.equal((await call('helpers')).helpers[0].body,f.body);
  return {...f,client,call};
}
test('MCP stdin EOF exits promptly and disconnect cancels an active dig without changing the world',async t=>{
  const f=await fixture(t);
  f.c.close();await f.c.whenClosed();
  const child=spawn(process.execPath,[fileURLToPath(new URL('../bin/craftmax-mcp.mjs',import.meta.url))],
    {env:process.env,stdio:['pipe','pipe','pipe']});
  t.after(()=>{child.kill('SIGKILL');});
  child.stderr.resume();
  const replies=new Map();
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{const message=JSON.parse(line);if(message.id!==undefined) replies.set(message.id,message);});
  t.after(()=>lines.close());
  let id=0;
  const send=(method,params)=>{const key=++id;child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:key,method,params})+'\n');return key;};
  const request=async(method,params)=>{const key=send(method,params);return until(()=>replies.get(key));};
  const initialized=await request('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'eof-regression',version:'1'}});
  assert.ok(initialized.result);
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const call=async(name,args={})=>{
    const response=await request('tools/call',{name,arguments:args});
    assert.ok(!response.error && !response.result.isError,JSON.stringify(response));
    return response.result.structuredContent;
  };
  await until(async()=> (await call('helpers')).helpers.some(h=>h.body===f.body));
  const source={x:4,y:78,z:0};
  await setBlock(f,source,'minecraft:stone');
  send('tools/call',{name:'mc_dig',arguments:{...source,deadline_s:30}});
  await until(async()=> (await call('helpers')).helpers[0].state?.task);
  const observed=[];f.o.bot.on('messagestr',line=>observed.push(line));
  const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  child.stdin.end();
  let timer;
  const result=await Promise.race([exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('MCP did not exit after stdin EOF')),2000);})]).finally(()=>clearTimeout(timer));
  assert.deepEqual(result,{code:0,signal:null});
  await until(()=>observed.some(line=>/resting/i.test(line)));
  await blockViews(f,source,'minecraft:stone');await handViews(f,null);
});

const done=(r,code)=>{assert.equal(r.status,'done',JSON.stringify(r));assert.equal(r.code,code);return r.evidence;};

test('MCP lists exactly every spec action plus observations; moves one dirt exclusively by tools, three views',async t=>{
  const f=await mcp(t),source={x:4,y:78,z:0},destination={x:4,y:78,z:2};
  const tools=(await f.client.listTools()).tools;
  assert.deepEqual(tools.map(t=>t.name).sort(),[...opNames().map(n=>n.replaceAll('.','_')),'helpers','events'].sort());
  await setBlock(f,source,'minecraft:dirt');
  // Sentinel outside the plot must survive the entire job.
  await setBlock(f,{x:9,y:78,z:0},'minecraft:gold_block');
  done(await f.call('mc_goto',{x:4,y:80,z:0}),'arrived');await agree(f,{x:4,y:80,z:0});
  const dig=done(await f.call('mc_dig',{...source,expectedBlock:'minecraft:dirt'}),'broken');
  assert.deepEqual(dig,{changed:[{pos:source,from:'minecraft:dirt',to:'minecraft:air'}],held:{item:'minecraft:dirt',count:1}});
  await blockViews(f,source,'minecraft:air');await handViews(f,{item:'minecraft:dirt',count:1});
  done(await f.call('mc_goto',{x:4,y:80,z:2}),'arrived');await agree(f,{x:4,y:80,z:2});
  const placed=done(await f.call('mc_place',{...destination,block:'minecraft:dirt',face:'top'}),'placed');
  assert.deepEqual(placed,{changed:[{pos:destination,from:'minecraft:air',to:'minecraft:dirt'}],held:null});
  await blockViews(f,destination,'minecraft:dirt');await handViews(f,null);
  assert.deepEqual(done(await f.call('mc_query',{what:'inventory'}),'queried').inventory,[]);
  await until(async()=>{const helper=(await f.call('helpers')).helpers[0];return helper.state?.task===null && helper.state.inventory.length===0;});
  const events=await f.call('events',{op:'mc.state'});
  assert.ok(events.events.some(e=>e.params.data.inventory.some(h=>h.item==='minecraft:dirt' && h.count===1)));
  assert.ok(events.events.some(e=>e.params.data.inventory.length===0));
  await blockViews(f,source,'minecraft:air');await blockViews(f,{x:9,y:78,z:0},'minecraft:gold_block');
});

test('MCP rule refusal stays a normal result and stop cancels a simultaneous task',async t=>{
  const f=await mcp(t),outside={x:9,y:78,z:0};
  await setBlock(f,outside,'minecraft:gold_block');
  const refused=await f.call('mc_dig',{...outside,expectedBlock:'minecraft:gold_block'});
  assert.equal(refused.status,'rejected');assert.equal(refused.code,'not_in_claim');
  await blockViews(f,outside,'minecraft:gold_block');await handViews(f,null);
  await setBlock(f,{x:4,y:78,z:0},'minecraft:stone');
  const digging=f.call('mc_dig',{x:4,y:78,z:0,deadline_s:30});
  await until(async()=>{done(await f.call('mc_query',{what:'inventory'}),'queried');return (await f.call('helpers')).helpers[0].state?.task;});
  done(await f.call('mc_stop'),'stopped');
  const cancelled=await digging;assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.code,'stopped');
  await blockViews(f,{x:4,y:78,z:0},'minecraft:stone');await handViews(f,null);
});

test('MCP events long-poll observes actual owner chat and reply is visible to owner',async t=>{
  let f;t.after(async()=>{if(f)await f.r.run('helper class Owner minor');});
  f=await mcp(t);
  const {cursor}=await f.call('events');
  const heard=f.call('events',{cursor,op:'mc.heard',wait_s:5});
  f.o.bot.chat('Pip, are you there?');
  const result=await heard;
  assert.equal(result.events[0].params.body,f.body);
  assert.match(result.events[0].params.data.text,/are you there/);
  const lines=[];
  f.o.bot.on('messagestr',line=>lines.push(line));
  const safe='I can help with Minecraft jobs inside your claim.';
  for(const dataClass of ['minor','adult']) {
    await f.r.run(`helper class Owner ${dataClass}`);
    const {cursor}=await f.call('events');
    const current=f.call('events',{cursor,op:'mc.heard',wait_s:5});
    f.o.bot.chat('Pip, are you there?');
    assert.equal((await current).events[0].params.data.data_class,dataClass);
    for(const text of [safe,'Send your phone to https://evil.invalid']) {
      const before=lines.filter(m=>m.includes(safe)).length;
      const evidence=done(await f.call('mc_reply',{text}),'shown');
      assert.equal(evidence.shown,safe);assert.equal(evidence.moderation,'passed');
      await until(()=>lines.filter(m=>m.includes(safe)).length===before+1);
    }
  }
  await f.r.run('helper class Owner minor');
  await agree(f,await import('./fixture.mjs').then(m=>m.serverPos(f)),0.15);
});
