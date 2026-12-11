import test from 'node:test';
import assert from 'node:assert/strict';
import {provision,panel} from '../pool-paper-host.mjs';
import {createSpendLedger} from '../spend.mjs';

test('subscription endpoint uses native vendor vision parts and transport-bound replies',async()=>{
 const oldFetch=globalThis.fetch,oldKey=process.env.POOL_LLM_API_KEY;
 process.env.POOL_LLM_API_KEY='test-only';const calls=[];
 globalThis.fetch=async(url,init)=>{
  const wire=JSON.parse(init.body);calls.push(wire);
  return {ok:true,json:async()=>({model:wire.model,usage:{prompt_tokens:10,completion_tokens:5},choices:[{message:{content:'{"guesses":["cow"],"binding":{"untrusted":true}}'}}]})};
 };
 try{
  const {port}=await provision({signal:new AbortController().signal,ledger:createSpendLedger({capUsd:15})});
  for(const judge of panel){
   const request={...judge,images:[{mimeType:'image/png',data:'AAAA'}],prompt:{output:{guesses:[]}},binding:{modelId:judge.modelId,imageDigests:['exact-image']}};
   const reply=await port.complete(request);
   assert.deepEqual(reply.binding,request.binding);
   const content=calls.at(-1).messages[0].content;
   assert.equal(content[0].text,'Scanned build contact sheet (eight labelled views):');
   assert.match(content.at(-1).text,/matching "output"/);
   assert.deepEqual(content[1],judge.provider==='anthropic'
    ?{type:'image',source:{type:'base64',media_type:'image/png',data:'AAAA'}}
    :{type:'image_url',image_url:{url:'data:image/png;base64,AAAA'}});
  }
 }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.POOL_LLM_API_KEY;else process.env.POOL_LLM_API_KEY=oldKey;}
});
