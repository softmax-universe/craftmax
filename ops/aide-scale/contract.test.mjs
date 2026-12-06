import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step} from '../../minds/core/index.js';
import {jobFor,replay,validateCompletion,quantile} from './contract.mjs';
test('T-LOAD-aide-scale: authored recording completes the actual pure mind',()=>{
  const body='h_0';let memory=initialMemory(body),event={kind:'job.start',body,payload:jobFor('j0')},index=0,steps=0;
  for(;steps<8;steps++){
    const result=step(event,memory);memory=result.memory;
    if(!result.actions.length)break;
    assert.equal(result.actions.length,1);
    const a=result.actions[0];event={kind:'mc.result',body,correlation_id:a.correlation_id,payload:replay(a,index++,body)};
  }
  assert.equal(index,5);assert.equal(steps+1,6);assert.equal(memory.job.status,'done');assert.equal(memory.inFlight,null);
});
test('replay refuses wrong body, order and expectedBlock',()=>{
  const a={kind:'mc.goto',body:'h_0',correlation_id:'h_0:1',payload:{x:1,y:64,z:1,r:1}};
  assert.throws(()=>replay(a,0,'h_1'));assert.throws(()=>replay(a,1,'h_0'));
  assert.throws(()=>replay({...a,kind:'mc.dig',payload:{x:1,y:64,z:1,expectedBlock:'minecraft:dirt'}},1,'h_0'));
});
test('completion never counts an AIDE event acknowledgement',()=>{
  const expected={run:'r0',body:'h_0',job:'j',index:5};
  assert.throws(()=>validateCompletion({data:{}},expected));
  const item={run:'r0',body:'h_0',job:'j',actions:5,entered:100,finished:200,samples:Array.from({length:6},()=>({ms:1})),sandbox:{bootstrapHidden:true,databaseHidden:true}};
  validateCompletion(item,expected);
  assert.throws(()=>validateCompletion({...item,body:'h_1'},expected));
  assert.throws(()=>validateCompletion(item,{...expected,index:4}));
  assert.throws(()=>validateCompletion({...item,sandbox:{}},expected));
  for(const entered of [NaN,Infinity,'not-a-timestamp',-1,201])assert.throws(()=>validateCompletion({...item,entered},expected));
  assert.throws(()=>validateCompletion(item,{...expected,sent:101}));
});
test('nearest-rank percentiles retain slow samples',()=>{
  assert.equal(quantile([1000,1,2,3],.99),1000);assert.equal(quantile([4,1,3,2],.5),2);assert.throws(()=>quantile([],.99));
});
