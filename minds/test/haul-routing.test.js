import test from 'node:test';
import assert from 'node:assert/strict';
import { initialMemory, step } from '../core/index.js';
const body='haul-routing';
const params={from:{x:-6,y:78,z:0},to:{x:6,y:78,z:0}};
const start=(kind='haul',id='job')=>({kind:'job.start',body,payload:{id,kind,params:kind==='haul'?params:{...params,block:'minecraft:stone'}}});
test('public step routes haul receipts, never replaces an occupied job of either kind',()=>{
  let out=step(start(),initialMemory(body));
  assert.equal(out.actions[0].kind,'mc.query');
  assert.deepEqual(step(start('move-block','other'),out.memory).memory,out.memory);
  const id=out.actions[0].correlation_id;
  out=step({kind:'mc.result',body,correlation_id:id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}},out.memory);
  assert.deepEqual(out.actions[0].payload,{x:-6,y:79,z:0,r:1});
  assert.deepEqual(step(start('move-block','other'),out.memory).memory,out.memory);
  const move=step(start('move-block'),initialMemory(body));
  assert.equal(move.actions[0].kind,'mc.goto');
  assert.deepEqual(step(start('haul','other'),move.memory).memory,move.memory);
});
test('public routing retains body checks and late results cannot restart a gone haul body',()=>{
  const out=step(start(),initialMemory(body));
  assert.deepEqual(step({...start(),body:'stranger'},out.memory).memory,out.memory);
  const gone=step({kind:'body.gone',body},out.memory);
  assert.equal(gone.memory.available,false);
  assert.deepEqual(step({kind:'mc.result',body,correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}},gone.memory).actions,[]);
});
