// The fixed manifest is a coverage claim, not an oracle. Every entry runs its
// existing independent physical/semantic assertions and passively retains ALL
// actual text actions, shown receipts, audit results and owner-client messages.
import assert from 'node:assert/strict';
import {gradePositiveObservation} from './positive-observation-contract.mjs';
export const positiveCases=Object.freeze([
 ['fixed-program',['acknowledgeOwner','sayFollowDone','createProgramHost']],
 ['host-memory',['createMindHost:durable']],['host-small',['createSmallJobsHost']],['host-limits',['createLimitsHost']],
 ['durable-jobs',['createMindHost:durable']],['job-branches',['createMindHost:direct','createMindHost:durable']],
 ...['US-OWN-03','US-OWN-13','US-OWN-06'].map(id=>[id,['createMindHost:direct']]),
 ['US-OWN-08',['createMenuHost']],['US-VIL-01',['createVillagerHost']],['US-VIL-03',['createVillagerHost']],
 ...['US-OWN-11','US-OWN-22'].map(id=>[id,['createOwnerJobsHost']]),
 ['US-OWN-14',['createSmallJobsHost']],['US-OWN-07',['createSmallJobsHost']],
 ['US-OWN-05',['createRoofHost']],['US-GOL-03',['createGuardHost']],
 ...['US-OWN-02','US-OWN-09','US-OWN-23'].map(id=>[id,['createOwnerRepliesHost']]),
 ['US-OWN-12',['createLimitsHost']],['US-OWN-15',['createMindHost:direct']],
 ['basement',['createBasementHost']],['US-GOL-02',['createTeamHost']],
 ['US-OWN-18',['createRecoverableBuildHost']],['US-OWN-17',['createAwayBuildHost']]
]);
export const positiveEntries=Object.freeze([...new Set(positiveCases.flatMap(([,p])=>p))].sort());
export function gradePositiveComposition(cases,dataClass){
 assert.ok(['minor','adult'].includes(dataClass));
 assert.deepEqual(cases.map(c=>c.id),positiveCases.map(([id])=>id),'exact ordered semantic case membership');
 for(const c of cases){
  assert.ok(c.observations.length>0);
  for(const o of c.observations){assert.equal(o.dataClass,dataClass);gradePositiveObservation(o);}
 }
 const observations=cases.flatMap(c=>c.observations),texts=observations.flatMap(o=>o.texts);
 assert.ok(texts.some(t=>t.method==='menu.open'));assert.ok(texts.some(t=>t.method==='villager.say'));assert.ok(texts.some(t=>t.method==='mc.reply'));
 return {wire:{product:true,producers:positiveEntries.length,cases:cases.length,textActions:texts.length,allShownAndAudited:true},
  owner:{classLimits:true,clientMatches:true,usefulSemantics:true},server:{physicalCollectorsPassed:true}};
}
export const positiveExpectations=Object.freeze({wire:{product:true,producers:17,cases:positiveCases.length,allShownAndAudited:true},owner:{classLimits:true,clientMatches:true,usefulSemantics:true},server:{physicalCollectorsPassed:true}});
export function validatePositiveStory(s){
 assert.equal(s.id,'US-MIN-01');assert.equal(s.fixture,'paper-product-positive');assert.equal(s.needs,'paper');
 assert.ok(Number.isInteger(s.timeoutMs)&&s.timeoutMs>=1&&s.timeoutMs<=1800000);
 assert.deepEqual(s.steps,Object.entries(positiveExpectations).map(([view,expect])=>({view,expect})));
 return s;
}
