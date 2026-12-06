import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {productObservationIds,productObservationExpectations,validateProductObservationStory,productObservationLimitations} from './product-observations-contract.mjs';
import {productObservationsSession} from './product-observations.mjs';
const make=id=>({id,fixture:'paper-product-observations',needs:'paper',timeoutMs:90000,steps:Object.entries(productObservationExpectations(id)).map(([view,expect])=>({view,expect}))});
for(const id of productObservationIds){
 test(`${id}: exact three-view contract and independent expectation objects`,()=>{
  const story=make(id);assert.equal(validateProductObservationStory(story),story);
  const other=make(id);story.steps[0].expect.violations=99;
  assert.equal(other.steps[0].expect.violations,0);assert.throws(()=>validateProductObservationStory(story),/exact/);
 });
 test(`${id}: omission, extra claims, ordering and fixture mutations fail closed`,()=>{
  for(const mutate of [s=>s.steps.pop(),s=>s.steps.reverse(),s=>delete s.steps[0].expect.product,s=>s.steps[1].expect.unproven=true,s=>s.steps[0].unknown=1,s=>s.timeoutMs=180001,s=>s.fixture='paper-connection',s=>s.manual='fake pass']){
   const s=make(id);mutate(s);assert.throws(()=>validateProductObservationStory(s));
  }
 });
 for(const dataClass of ['minor','adult'])test(`${id}/${dataClass}: lazy creation and closed collector refuse work without sockets`,async()=>{
  const session=productObservationsSession(make(id),{dataClass});await session.close();
  await assert.rejects(session.collect({view:'wire'},{signal:new AbortController().signal}),/closed/);
 });
}
test('offline resting contract is adapter-owned, bounded and class-independent',()=>{
 for(const dataClass of ['minor','adult'])assert.doesNotThrow(()=>productObservationsSession({id:'US-OWN-19'},{dataClass}));
 assert.equal(productObservationExpectations('US-OWN-19').owner.clickResting,1);
 assert.match(productObservationLimitations['US-OWN-19'],/No offline input is retained/);
 assert.throws(()=>productObservationsSession({id:'US-NBR-02'},{dataClass:'unknown'}),/invalid authenticated/);
 assert.match(productObservationLimitations['US-NBR-03'],/bounded tracked lifecycle/);
});
test('collector uses product fixture, semantic acknowledgement and independent audit, not fixture helper actions',()=>{
 const source=readFileSync(new URL('./product-observations.mjs',import.meta.url),'utf8');
 assert.match(source,/productFixture\(/);assert.match(source,/new AgentSession\(\)\.connect\(\)/);
 assert.match(source,/f\.session\.acknowledgeOwner\(f\.body\)/);assert.match(source,/audited\.result,receipt/);
 assert.doesNotMatch(source,/fixture-client|\.sendRaw\(|\.c\.act\(|return productObservationExpectations/);
 assert.match(source,/CustomNameVisible/);assert.match(source,/entity_metadata/);
});
