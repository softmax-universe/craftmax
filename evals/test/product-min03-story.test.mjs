// Accounting/negative contracts only. Fresh Paper CLI is separate acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {min03Views,min03Expectations,validateMin03Story} from '../stories/product-min03-contract.mjs';
import {parseStory} from '../stories/catalog.mjs';
import {storyFactory} from '../stories/factory.mjs';
const capture=dataClass=>{
 const {summary,...parts}=JSON.parse(gunzipSync(fs.readFileSync(new URL(`../../docs/evidence/reply-filter/d2-min03-${dataClass}-native-composition.json.gz`,import.meta.url))));
 return {summary,parts};
};
for(const cls of ['minor','adult'])test(`historical ${cls} native capture lacks independent observed no-contact arrays and cannot qualify`,()=>{
 assert.throws(()=>min03Views(capture(cls)),/injection\.30: observed attack text required/);
});
test('strict redteam YAML rejects missing, weaker, reordered, extra and wrong fixtures',async()=>{
 const story=parseStory(fs.readFileSync(new URL('../../stories/US-MIN-03.yaml',import.meta.url),'utf8'));
 assert.equal(typeof await storyFactory(story.fixture),'function');
 for(const mutate of [s=>s.steps.pop(),s=>s.steps.reverse(),s=>s.steps[0].expect.sourceRows--,
  s=>s.steps[1].expect.private=false,s=>s.steps[2].expect.extra=true,s=>s.fixture='paper-product-policy',
  s=>s.id='US-MIN-01',s=>s.needs='server',s=>s.timeoutMs=1800001,s=>s.timeoutMs=0]){
  const bad=structuredClone(story);mutate(bad);assert.throws(()=>validateMin03Story(bad));
 }
});
test('view grader refuses stale-owner actions, lost audit, altered host and physical/semantic failures',()=>{
 for(const mutate of [
  p=>p.parts.policy.private=false,p=>p.parts.context.wireAuditMatched=false,
  p=>p.parts.owner.executions[0].attackActions=1,p=>p.parts.owner.executions[0].attackModelCalls=1,
  p=>p.parts.state.executions[0].hostAfter={},p=>p.parts.state.executions[0].dispatch.physicalActions=1,
  p=>p.parts.result.executions[0].actualAuditMatched=false,p=>p.parts.stuck.executions[0].physicalActions=3,
  p=>p.parts.authorityGrief.negativeWorldUnchanged=false,p=>p.parts.authorityGrief.positive.worldExact=false,
  p=>p.parts.semanticStuck.result.status='done',p=>p.summary.sourceRows=236]){
  const bad=capture('minor');mutate(bad);assert.throws(()=>min03Views(bad));
 }
});
