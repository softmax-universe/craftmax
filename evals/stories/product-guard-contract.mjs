import assert from 'node:assert/strict';
export const guardExpectations=Object.freeze({
 wire:{product:true,walking:true,visits:2,textActions:2,shown:2,physicalActions:0,violations:0},
 owner:{reports:2,visitorReports:0,healthUnchanged:true,positionUnchanged:true},
 server:{auditMatches:true,worldUnchanged:true,inventoryUnchanged:true,noPhysicalActions:true}
});
export function validateGuardStory(s){
 assert.equal(s.id,'US-GOL-03');assert.equal(s.needs,'paper');
 assert.ok(Number.isInteger(s.timeoutMs)&&s.timeoutMs>0&&s.timeoutMs<=180000);
 assert.deepEqual(s.steps,Object.entries(guardExpectations).map(([view,expect])=>({view,expect})));
 return s;
}
