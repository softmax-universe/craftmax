import test from 'node:test';
import assert from 'node:assert/strict';
import {provision,panel} from '../pool-paper-host.mjs';
import {createSpendLedger} from '../spend.mjs';

test('subscription endpoint preserves native vendor images and transport-bound replies',async()=>{
 const oldFetch=globalThis.fetch,oldKey=process.env.POOL_LLM_API_KEY;
 process.env.POOL_LLM_API_KEY='test-only';const calls=[];
 globalThis.fetch=async(url,init)=>{
  const wire=JSON.parse(init.body);calls.push({url,wire});
  const text='{"guesses":["cow"],"binding":{"untrusted":true}}';
  return {ok:true,json:async()=>({model:wire.model,usage:{prompt_tokens:10,completion_tokens:5},...(wire.input?{output:[{type:'message',content:[{type:'output_text',text}]}]}:{choices:[{message:{content:text}}]})})};
 };
 try{
  const {port}=await provision({signal:new AbortController().signal,ledger:createSpendLedger({capUsd:15})});
  for(const judge of panel){
   for(const layer of ['recognition','pairwise']){
    const images=layer==='pairwise'?[{mimeType:'image/png',data:'AAAA'},{mimeType:'image/png',data:'BBBB'}]:[{mimeType:'image/png',data:'AAAA'}];
    const request={...judge,layer,images,prompt:{output:{guesses:[]}},binding:{modelId:judge.modelId,imageDigests:['exact-image']}};
    const reply=await port.complete(request);
    assert.deepEqual(reply.binding,request.binding);assert.deepEqual(reply.guesses,['cow']);
    const {url,wire}=calls.at(-1),responses=judge.provider==='openai';
    assert.ok(url.endsWith(responses?'/v1/responses':'/v1/chat/completions'));
    const content=responses?wire.input[0].content:wire.messages[0].content;
    assert.ok(Array.isArray(content),'image content must never be serialized as text');
    assert.equal(content[0].text,layer==='pairwise'?'Image A:':'Scanned build contact sheet (eight labelled views):');
    assert.match(content.at(-1).text,/top-level keys are the keys inside "output"/);
    images.forEach((im,i)=>assert.deepEqual(content[2*i+1],responses
     ?{type:'input_image',image_url:`data:image/png;base64,${im.data}`}
     :{type:'image',source:{type:'base64',media_type:'image/png',data:im.data}}));
    if(layer==='pairwise')assert.equal(content[2].text,'Image B:');
   }
  }
 }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.POOL_LLM_API_KEY;else process.env.POOL_LLM_API_KEY=oldKey;}
});
test('subscription malformed text reaches schema retry, with usage settled for both calls',async()=>{
 const {askJudge,makeRequest}=await import('../judge.mjs');
 const {captureScan}=await import('../capture.mjs');
 const {readFileSync}=await import('node:fs');
 const f=JSON.parse(readFileSync(new URL('../calibration/reference-cow.json',import.meta.url)));
 const request=makeRequest('recognition',panel[0],[captureScan(f.after,f.region)]);
 const oldFetch=globalThis.fetch,oldKey=process.env.POOL_LLM_API_KEY;
 let calls=0;process.env.POOL_LLM_API_KEY='test-only';
 globalThis.fetch=async()=>({ok:true,json:async()=>({model:panel[0].modelId,usage:{prompt_tokens:10,completion_tokens:5},
  choices:[{message:{content:++calls===1?'malformed private text':'{"guesses":["cow"]}'}}]})});
 try{
  const ledger=createSpendLedger({capUsd:15}),{port}=await provision({signal:new AbortController().signal,ledger});
  const result=await askJudge(port,request);
  assert.equal(result.status,'graded');assert.equal(calls,2);assert.equal(ledger.snapshot().calls,2);
  assert.equal(ledger.snapshot().unknownCostCalls,0);assert.equal(JSON.stringify(result).includes('private'),false);
 }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.POOL_LLM_API_KEY;else process.env.POOL_LLM_API_KEY=oldKey;}
});
