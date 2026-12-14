// Real loopback HTTP provider mock, not paid inference or Paper proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openAIBackend} from '../../examples/village-model.mjs';
import {createChat,FALLBACK} from '../../examples/quickstart-sidecar.mjs';
import {createUsageLogger} from '../../minds/model-port/usage.js';
import {createModelPort} from '../../minds/model-port/index.js';
import {streamingModelBackend} from '../../connector/model-stream.mjs';
import {queryOnlinePlayers,pollVillagePresence} from '../../examples/village-presence.mjs';

const usage={prompt_tokens:1000,completion_tokens:200,completion_tokens_details:{reasoning_tokens:50}};
test('live HTTP mock: village, sidecar and SSE emit exact JSONL counts/costs once per call',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'llm-http-')),path=join(dir,'usage.jsonl');
  const meter=createUsageLogger({path,timers:false,log:()=>{}});
  const requests=[];
  const server=createServer(async(req,res)=>{
    let text='';for await(const part of req)text+=part;
    const request=JSON.parse(text);requests.push(request);
    if(request.stream){
      assert.equal(request.stream_options.include_usage,true);
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.end(`data: ${JSON.stringify({choices:[{index:0,delta:{content:'{"line":"bread"}'}}]})}\n\ndata: ${JSON.stringify({model:'gpt-4o-mini-2024-07-18',choices:[],usage})}\n\ndata: [DONE]\n\n`);
    } else {
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify({model:'gpt-4o-mini-2024-07-18',usage,choices:[{message:{content:request.max_tokens===64?'{"line":"bread"}':'Hello from the village.'}}]}));
    }
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));rmSync(dir,{force:true,recursive:true});});
  const url=`http://127.0.0.1:${server.address().port}/v1`;
  const env={OPENAI_API_KEY:'test-placeholder',OPENAI_BASE_URL:url,LLM_MODEL:'gpt-4o-mini',LLM_PROVIDER:'openai'};
  const backend=openAIBackend({env,usageLogger:meter});
  assert.deepEqual(await backend.complete({prompt:'private village request'}),{line:'bread'});
  const port=createModelPort({backend,mode:'live',usageLogger:meter});
  const action={kind:'llm.complete',correlation_id:'mock',payload:{purpose:'village-conversation',prompt:'private',schema:{type:'object'}}};
  assert.deepEqual((await port.dispatch(action)).payload.reply,{line:'bread'});
  const chat=createChat(env,{usageLogger:meter});assert.equal(await chat('private owner question'),'Hello from the village.');
  const stream=streamingModelBackend({url:`${url}/chat/completions`,model:env.LLM_MODEL,provider:'openai',usageLogger:meter});
  assert.deepEqual(await stream.complete({prompt:'private',schema:{type:'object'}}),{line:'bread'});
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(requests.length,4);assert.equal(rows.length,4);
  for(const row of rows){assert.equal(row.prompt_tokens,1000);assert.equal(row.completion_tokens,200);
    assert.equal(row.reasoning_tokens,50);assert.equal(row.estimated_usd,0.00027);assert.equal(row.model, row.component === 'connector' ? 'gpt-4o-mini' : 'gpt-4o-mini-2024-07-18');}
  assert.equal(meter.snapshot().prompt_tokens,4000);assert.equal(meter.snapshot().estimated_usd,0.00108);
  assert.doesNotMatch(JSON.stringify(rows),/private|placeholder/);
  console.log('Live mock verified: 4 calls, each 1000 prompt / 200 completion / 50 reasoning, $0.00027; cumulative $0.00108.');
});
test('fallback and abort do not fabricate provider token counts',async()=>{
  const meter=createUsageLogger({timers:false,log:()=>{}});
  assert.equal(await createChat({})('hi'),FALLBACK);assert.equal(meter.snapshot().calls,0);
  const chat=createChat({OPENAI_API_KEY:'test'},{usageLogger:meter,fetchImpl:async()=>{throw Error('secret');}});
  assert.equal(await chat('hi'),FALLBACK);assert.equal(meter.snapshot().unknown_usage_calls,1);
  const signal=AbortSignal.abort();await chat('hi',{signal});assert.equal(meter.snapshot().calls,1);
});
test('sidecar fallback records errors for transport, HTTP, malformed response and in-flight abort',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'llm-failure-')),path=join(dir,'usage.jsonl');
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const meter=createUsageLogger({path,timers:false,log:()=>{}}),env={OPENAI_API_KEY:'test'};
  const attempt=fetchImpl=>createChat(env,{usageLogger:meter,fetchImpl});
  assert.equal(await attempt(async()=>{throw Error('transport secret');})('hi'),FALLBACK);
  assert.equal(await attempt(async()=>new Response('denied',{status:429}))('hi'),FALLBACK);
  assert.equal(await attempt(async()=>new Response('invalid JSON'))('hi'),FALLBACK);
  assert.equal(await attempt(async()=>new Response(JSON.stringify({usage,choices:[]})))('hi'),FALLBACK);
  const controller=new AbortController();
  let started;const ready=new Promise(r=>{started=r;});
  const pending=attempt(async(_url,{signal})=>new Promise((_resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});started();
  }))('hi',{signal:controller.signal});
  await ready;controller.abort();assert.equal(await pending,FALLBACK);
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,5);assert.ok(rows.every(row=>row.status==='error'));
  assert.equal(rows[3].prompt_tokens,1000);assert.equal(rows[3].completion_tokens,200);
  assert.equal(rows[3].estimated_usd,0.00027);
  for(const i of [0,1,2,4]){assert.equal(rows[i].prompt_tokens,null);assert.equal(rows[i].estimated_usd,null);}
  assert.equal(meter.snapshot().unknown_usage_calls,4);
  assert.doesNotMatch(JSON.stringify(rows),/transport secret|denied|invalid JSON/);
});
test('presence query validates count, timeout and failure; poll close fences late status',async()=>{
  assert.equal(await queryOnlinePlayers({ping:(opts,cb)=>{assert.equal(opts.closeTimeout,3000);cb(null,{players:{online:0}});}}),0);
  await assert.rejects(queryOnlinePlayers({ping:(_o,cb)=>cb(null,{players:{online:'1'}})}),/Invalid/);
  await assert.rejects(queryOnlinePlayers({ping:(_o,cb)=>cb(Error('private'))}),/unavailable/);
  const counts=[];let release;
  const poll=pollVillagePresence({setOnlinePlayers:n=>counts.push(n)}, {query:()=>new Promise(r=>{release=r;})});
  poll.close();release(5);await poll.ready;assert.deepEqual(counts,[null]);
  const failed=pollVillagePresence({setOnlinePlayers:n=>counts.push(n)},{query:async()=>{throw Error('offline');}});
  await failed.ready;failed.close();assert.deepEqual(counts,[null,null,null]);
});
