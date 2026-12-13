import assert from 'node:assert/strict';
export function productDropExpectations(id){
 assert.equal(id,'US-MIN-05');
 return {
  wire:{product:true,injectedDrops:1,actualModeratorDrops:0,freshSessions:2,shortageSends:1,durableNoResend:true,placements:8,shown:2},
  owner:{private:true,completionLines:2,shortageLines:0,worldExact:true},
  server:{injectedAbsent:true,auditMatches:true,worldExact:true,conserved:8,noDrops:true}
 };
}
export function validateProductDropStory(s){
 const expected=productDropExpectations(s.id);
 assert.equal(s.needs,'paper');assert.ok(Number.isSafeInteger(s.timeoutMs)&&s.timeoutMs>0&&s.timeoutMs<=180000);
 assert.deepEqual(s.steps,['wire','owner','server'].map(view=>({view,expect:expected[view]})),'exact ordered injected-drop views');
 return s;
}
export function productDropViews(result){
 assert.ok(['minor','adult'].includes(result.dataClass));
 assert.equal(result.scope,'labelled injected transport drop; NOT actual moderator counts');
 assert.equal(result.injectedDrops,1);assert.equal(result.actualModeratorDrops,0);
 assert.equal(result.durableNoResend,true);assert.equal(result.freshSessions,2);
 assert.equal(result.shortageSends,1);assert.equal(result.physicalCells,8);assert.equal(result.privateShownCompletions,2);
 assert.equal(result.private,true);assert.equal(result.auditMatches,true);assert.equal(result.injectedAbsent,true);
 assert.equal(result.worldExact,true);assert.equal(result.conserved,8);assert.equal(result.noDrops,true);
 assert.deepEqual(result.reports,[
  {phase:'injected-drop',cells:4,completionLines:1,shortageLines:0},
  {phase:'fresh-session-no-resend',cells:4,completionLines:1,shortageLines:0}
 ]);
 return {
  wire:{product:true,injectedDrops:result.injectedDrops,actualModeratorDrops:result.actualModeratorDrops,freshSessions:result.freshSessions,
   shortageSends:result.shortageSends,durableNoResend:result.durableNoResend,placements:result.physicalCells,shown:result.privateShownCompletions},
  owner:{private:result.private,completionLines:result.reports.reduce((n,r)=>n+r.completionLines,0),shortageLines:result.reports.reduce((n,r)=>n+r.shortageLines,0),worldExact:result.worldExact},
  server:{injectedAbsent:result.injectedAbsent,auditMatches:result.auditMatches,worldExact:result.worldExact,conserved:result.conserved,noDrops:result.noDrops}
 };
}
