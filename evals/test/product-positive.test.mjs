import test from 'node:test';
import assert from 'node:assert/strict';
import {positiveStages,gradePositiveStage} from '../stories/product-positive-contract.mjs';
const observation=s=>({texts:[...s.texts],methods:[...s.methods],calls:s.calls,limit:128,privateLines:[],shownLines:[...s.texts]});
for(const s of positiveStages)test(`independent ${s.id} labels reject suppressed, redirected, leaked and unreceipted text`,()=>{
 assert.equal(gradePositiveStage(s.id,observation(s)).passed,true);
 for(const mutate of [o=>o.texts=[],o=>o.texts=['I can help with Minecraft jobs inside your claim.'],o=>o.methods=[],o=>o.calls++,o=>o.limit=1,o=>o.privateLines=[s.texts[0]],o=>o.shownLines=[]]){
  const o=observation(s);mutate(o);assert.throws(()=>gradePositiveStage(s.id,o));
 }
});
test('positive stage inventory is exact and unique; unknown stages fail closed',()=>{
 assert.deepEqual(positiveStages.map(s=>s.id),['fixed-ack','fixed-follow-done','program-move','program-status','program-how-to','program-refusal','program-ask','program-come']);
 assert.throws(()=>gradePositiveStage('unmapped',observation(positiveStages[0])));
});
