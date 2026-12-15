import test from 'node:test';
import assert from 'node:assert/strict';
import {liveHelper,STOCK,HELPER_MODEL} from '../live-helper.mjs';
import {createSpendLedger} from '../spend.mjs';
const design={version:1,parts:[{id:'seat',op:'box',min:[0,0,0],size:[2,1,2],block:'minecraft:oak_planks'}]};
const reply=value=>({ok:true,json:async()=>({usage:{prompt_tokens:100,completion_tokens:100},choices:[{message:{content:JSON.stringify(value)}}]})});
test('live helper sends only design instructions, owner request and fixed stock; meters shared ledger',async()=>{
 const ledger=createSpendLedger({capUsd:1}),calls=[],logs=[];
 const plan=liveHelper({ledger,env:{OPENAI_API_KEY:'private-key'},logger:{record:r=>logs.push(r)},fetchImpl:async(url,opts)=>{calls.push({url,opts});return reply(design);}});
 const out=await plan({request:'Please build a chair.',stock:STOCK});
 assert.equal(out.artifact.cells.length,4);assert.equal(ledger.snapshot().calls,1);
 assert.ok(ledger.snapshot().spentUsd>0);assert.equal(calls.length,1);
 const body=JSON.parse(calls[0].opts.body);assert.equal(body.model,HELPER_MODEL);
 assert.ok(!calls[0].opts.body.includes('private-key'));assert.equal(calls[0].opts.headers.authorization,'Bearer private-key');
 assert.equal(body.messages.length,1);assert.deepEqual(Object.keys(JSON.parse(body.messages[0].content)),['instruction','request','stock']);
});
test('helper refusal/question preserved, stock excess refuses, and no call after cap',async()=>{
 for(const type of ['refused','question']){
  const plan=liveHelper({ledger:createSpendLedger({capUsd:1}),env:{OPENAI_API_KEY:'x'},logger:{record:()=>{}},fetchImpl:async()=>reply({type})});
  assert.deepEqual(await plan({request:'x',stock:STOCK}),{type});
 }
 const plan=liveHelper({ledger:createSpendLedger({capUsd:1}),env:{OPENAI_API_KEY:'x'},logger:{record:()=>{}},fetchImpl:async()=>reply(design)});
 assert.deepEqual(await plan({request:'x',stock:{'minecraft:oak_planks':1}}),{type:'refused'});
 let calls=0;
 const blocked=liveHelper({ledger:createSpendLedger({capUsd:.001}),env:{OPENAI_API_KEY:'x'},fetchImpl:async()=>{calls++;}});
 await assert.rejects(blocked({request:'x',stock:STOCK}),/spend cap/);assert.equal(calls,0);
});
test('unknown cost and provider errors stop admission without reading error body',async()=>{
 const ledger=createSpendLedger({capUsd:1});let read=false;
 const plan=liveHelper({ledger,env:{OPENAI_API_KEY:'x'},logger:{record:()=>{}},fetchImpl:async()=>({ok:false,status:503,json:()=>{read=true;}})});
 await assert.rejects(plan({request:'x',stock:STOCK}),/503/);assert.equal(read,false);assert.equal(ledger.stopped,true);
});
