import test from 'node:test';
import assert from 'node:assert/strict';
import {planOptional,validateCompositeReceipt} from '../src/optional-acts.mjs';
test('reverse strip partial native receipt follows first-corner top-down order',()=>{
  const args={x:0,y:1,z:3,x2:0,y2:2,z2:0},cells=planOptional('mc.clear_area',args);
  assert.deepEqual(cells[0],{x:0,y:2,z:3});
  const result={status:'cancelled',code:'stopped',evidence:{changed:[{pos:{x:0,y:2,z:3},from:'minecraft:dirt',to:'minecraft:air'}],skipped:[],completed:1}};
  assert.doesNotThrow(()=>validateCompositeReceipt('mc.clear_area',args,cells,result));
  result.evidence.changed[0].pos.z=0;
  assert.throws(()=>validateCompositeReceipt('mc.clear_area',args,cells,result),/contradictory/);
});
