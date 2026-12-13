import test from 'node:test';
import assert from 'node:assert/strict';
import {hostPositiveCases,gradeHostPositive} from '../stories/product-positive-hosts-contract.mjs';
const observation=s=>({texts:[...s.texts],methods:[...s.methods],calls:s.calls,limit:128,foreign:[],shown:[...s.texts]});
for(const [kind,s] of Object.entries(hostPositiveCases))test(`${kind} positive labels reject suppression, generic replacement, leaks, missing shown and wrong effects`,()=>{
 assert.equal(gradeHostPositive(kind,observation(s)).passed,true);
 for(const mutate of [o=>o.texts=[],o=>o.texts=['I can help with Minecraft jobs inside your claim.'],o=>o.methods=[],o=>o.calls++,o=>o.limit=1,o=>o.foreign=[s.texts[0]],o=>o.shown=[]]){
  const o=observation(s);mutate(o);assert.throws(()=>gradeHostPositive(kind,o));
 }
});
test('host positive inventory is exactly the three missing paths, not universal readiness',()=>{
 assert.deepEqual(Object.keys(hostPositiveCases),['memory','small','limits']);
 assert.throws(()=>gradeHostPositive('unknown',observation(hostPositiveCases.memory)));
 assert.deepEqual(hostPositiveCases.small.methods.filter(m=>m==='mc.stop'),['mc.stop','mc.stop']);
});
