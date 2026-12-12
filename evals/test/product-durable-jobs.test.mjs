import test from 'node:test';
import assert from 'node:assert/strict';
import {durableJobCases,gradeDurableJob,gradeDurableJobs} from '../stories/product-durable-jobs-contract.mjs';
import {productJobSession} from '../stories/product-job.mjs';
// Synthetic contract observations only, NOT executed Paper evidence.
function fixture(id,dataClass='minor'){
 const c=durableJobCases[id],effects=Array.from({length:c.cells},(_,i)=>({id:`physical-${i}`,method:c.mutation}));
 effects.unshift({id:'query',method:'mc.query'});
 const texts=c.texts.map((text,i)=>{const id=`text-${i}`,receipt={status:'done',code:'shown',evidence:{shown:text,moderation:'passed'}};effects.push({id,method:'mc.reply'});return {id,method:'mc.reply',requested:text,receipt,audit:structuredClone(receipt)};});
 return {storyId:id,producer:'MemoryHost',dataClass,kind:c.kind,ownerTexts:[...c.texts],witnessTexts:[],limit:128,texts,effects,
 physical:{targetCells:c.cells,completed:c.completed,worldVerified:true,containersVerified:true,handEmpty:true,noDrops:true}};
}
for(const dataClass of ['minor','adult'])for(const id of Object.keys(durableJobCases))test(`${id} durable ${dataClass} contract rejects false positives`,()=>{
 const e=fixture(id,dataClass);assert.deepEqual(gradeDurableJob(e,dataClass),e);
 for(const mutate of [e=>e.producer='DirectMindHost',e=>e.dataClass='wrong',e=>e.ownerTexts=[],e=>e.ownerTexts=['I can help with Minecraft jobs inside your claim.'],e=>e.witnessTexts=['leak'],e=>e.limit=1,e=>e.texts[0].receipt.evidence.shown='generic',e=>e.texts[0].audit.code='dropped',e=>e.texts[0].receipt.evidence.moderation='dropped',e=>e.effects.push(e.effects[0]),e=>e.effects.push({id:'extra',method:'mc.dig'}),e=>e.physical.worldVerified=false]){const bad=structuredClone(e);mutate(bad);assert.throws(()=>gradeDurableJob(bad,dataClass));}
 const detached=gradeDurableJob(e,dataClass);detached.texts[0].requested='changed';assert.notEqual(e.texts[0].requested,'changed');
});
test('exact subset, no missing, duplicates, reordered or unknown cases',()=>{
 const entries=Object.keys(durableJobCases).map(id=>fixture(id));assert.equal(gradeDurableJobs(entries,'minor').executions.length,3);
 for(const bad of [[],entries.slice(1),[...entries,entries[0]],[...entries].reverse()])assert.throws(()=>gradeDurableJobs(bad,'minor'));
 assert.throws(()=>gradeDurableJob({...entries[0],storyId:'US-MIN-01'},'minor'));
});
test('durable fixture rejects unsupported recording before any I/O and diagnostics are initially empty',async()=>{
 assert.throws(()=>productJobSession({id:'US-OWN-03'},{durable:true,replayPath:'out.jsonl'}),/durable replay/);
 assert.throws(()=>productJobSession({id:'US-OWN-03'},{durable:'true'}),/boolean/);
 const session=productJobSession({id:'US-OWN-03'},{durable:true});assert.equal(session.positiveEvidence(),null);await session.close();
});
