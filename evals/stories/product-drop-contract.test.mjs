import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseStory} from './catalog.mjs';
import {storyFactory} from './factory.mjs';
import {storyBinding} from '../replay/story-census.mjs';
import {storyDeadline} from '../replies/story-map.mjs';
import {productDropExpectations,productDropViews} from './product-drop-contract.mjs';
const sample=()=>({scope:'labelled injected transport drop; NOT actual moderator counts',dataClass:'minor',injectedDrops:1,actualModeratorDrops:0,
 durableNoResend:true,freshSessions:2,physicalCells:8,privateShownCompletions:2,shortageSends:1,
 private:true,auditMatches:true,injectedAbsent:true,worldExact:true,conserved:8,noDrops:true,
 reports:[{phase:'injected-drop',cells:4,completionLines:1,shortageLines:0},{phase:'fresh-session-no-resend',cells:4,completionLines:1,shortageLines:0}]});
test('drop contract rejects missing physical, durable, private and actual-audit proof; injected counts stay separate',()=>{
 for(const dataClass of ['minor','adult'])assert.deepEqual(productDropViews({...sample(),dataClass}),productDropExpectations('US-MIN-05'));
 for(const mutate of [r=>r.dataClass='unknown',r=>r.scope='actual moderation',r=>r.injectedDrops=0,r=>r.actualModeratorDrops=1,
  r=>r.durableNoResend=false,r=>r.freshSessions=1,r=>r.shortageSends=2,r=>r.physicalCells=4,r=>r.privateShownCompletions=1,
  r=>r.private=false,r=>r.auditMatches=false,r=>r.injectedAbsent=false,r=>r.worldExact=false,r=>r.conserved=7,r=>r.noDrops=false,
  r=>r.reports.pop(),r=>r.reports.reverse(),r=>r.reports[1].shortageLines=1,r=>r.reports[0].completionLines=0]){
  const result=sample();mutate(result);assert.throws(()=>productDropViews(result));
 }
});
test('strict MIN05 YAML requires exact three views and bounded timeout; synchronous factory owns cleanup and replay fails closed',async()=>{
 const source=readFileSync(new URL('../../stories/US-MIN-05.yaml',import.meta.url),'utf8'),story=parseStory(source);
 assert.equal(storyDeadline(story.id,source),240000);
 assert.equal(storyBinding(story).mode,'unsupported');
 for(const mutate of [s=>s.id='US-MIN-01',s=>s.timeoutMs=180001,s=>s.timeoutMs=0,s=>s.needs='server',s=>s.steps.pop(),s=>s.steps.reverse(),s=>s.steps[0].expect.actualModeratorDrops=1,s=>s.steps[1].expect.private=false]){
  const s=structuredClone(story);mutate(s);assert.throws(()=>parseStory(JSON.stringify(s)));
 }
 const session=(await storyFactory(story.fixture))(story);
 assert.equal(typeof session.collect,'function');assert.equal(typeof session.close,'function');await session.close();
 await assert.rejects(session.collect(story.steps[0],{signal:new AbortController().signal}),/closed/);
});
