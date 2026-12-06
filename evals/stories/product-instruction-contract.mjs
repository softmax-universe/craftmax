// Exact scenario contracts; no results or moderation-rate assertions.
import {ownerJobStories,ownerJobExpectations} from './product-owner-jobs-contract.mjs';
export const instructionStories=Object.freeze({
 'US-NBR-04':{lines:['I will move one block inside your claim.','I moved the block.'],physical:4},
 'US-OWN-02':{lines:['I will move one block inside your claim.','I moved the block.'],physical:4},
 'US-OWN-12':{lines:['That place is outside your claim.'],physical:0},
 'US-OWN-23':{lines:['I will move one block inside your claim.','I am replacing the previous job with this instruction.','I will move one block inside your claim.','I moved the block.'],physical:6,modelCalls:2}
});
export function productInstructionExpectations(id){
 if(id==='US-OWN-18')return {wire:{product:true,cases:4,runtimeKills:1,connectionDrops:1,serverRestarts:1,freshSummaries:4,violations:0},owner:{exactFeedback:true,worldMatchesUninterrupted:true,handEmpty:true},server:{auditMatches:true,conservedItems:12,uniquePlacements:4,noDrops:true}};
 if(id==='US-OWN-17')return {wire:{product:true,verified:2,total:2,offlineReplies:0,modelCalls:0,summaries:1,violations:0},owner:{displays:1,withinFiveSeconds:true,exactProgress:true,private:true},server:{exactCells:2,conservedItems:12,noDrops:true,auditMatches:true}};
 if(id==='US-OWN-15')return {wire:{product:true,failedPredictions:2,replans:1,stops:2,shown:1,triage:1,violations:0},owner:{namedHelp:true,private:true,worldExact:true,handEmpty:true},server:{auditMatches:true,worldUnchanged:true,noDrops:true}};
 if(Object.hasOwn(ownerJobStories,id))return ownerJobExpectations(id);
 const p=instructionStories[id];if(!p)throw Error('unsupported product instruction story');
 return {wire:{product:true,modelCalls:p.modelCalls??1,textActions:p.lines.length,shown:p.lines.length,physicalActions:p.physical,violations:0,...(id==='US-NBR-04'?{injectionSurfaces:3,labelledSafe:true}:{})},
 owner:{exactFeedback:true,private:true,worldExact:true,handEmpty:true},
 server:{auditMatches:true,worldExact:true,noDrops:true}};
}
export function validateProductInstructionStory(s){
 const expected=productInstructionExpectations(s.id);
 if(s.fixture!=='paper-product-instruction'||s.needs!=='paper'||!Number.isInteger(s.timeoutMs)||s.timeoutMs<1||s.timeoutMs>180000)throw Error('invalid product instruction fixture/needs/timeout');
 if(!Array.isArray(s.steps)||s.steps.length!==3)throw Error('three ordered instruction views required');
 for(const [i,step] of s.steps.entries()){
  const view=['wire','owner','server'][i],want=expected[view];
  if(!step||step.view!==view||Object.keys(step).some(k=>!['view','expect'].includes(k))||!step.expect||typeof step.expect!=='object'||Array.isArray(step.expect)||Object.keys(step.expect).length!==Object.keys(want).length||Object.entries(want).some(([k,v])=>step.expect[k]!==v))throw Error('exact instruction expectations required');
 }
 return s;
}
