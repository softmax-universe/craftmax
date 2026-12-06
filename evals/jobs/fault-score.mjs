// Saved kill-before-first-mutation exams; no synthetic failed receipts.
import assert from 'node:assert/strict';
const eq=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}};
const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const pos=p=>keys(p,['x','y','z'])&&Number.isInteger(p.x)&&p.x>=-8&&p.x<=7&&Number.isInteger(p.z)&&p.z>=-8&&p.z<=7&&Number.isInteger(p.y)&&p.y>=78&&p.y<=85;
const slots=s=>Array.isArray(s)&&s.length<=1&&s.every(r=>keys(r,['slot','item','count'])&&r.slot===0&&r.item==='minecraft:dirt'&&Number.isInteger(r.count)&&r.count>=1&&r.count<=64);
export function validateFaultTask(t){
 assert.ok(keys(t,['id','category','world','job','expected','budget'])&&t.category==='fault'&&/^[a-z][a-z0-9-]{1,63}$/.test(t.id));
 assert.ok(keys(t.world,['blocks','source','destination','hand'])&&Array.isArray(t.world.blocks)&&t.world.blocks.length<=1&&t.world.blocks.every(p=>keys(p,['x','y','z','block'])&&pos({x:p.x,y:p.y,z:p.z})&&p.block==='minecraft:dirt')&&slots(t.world.source)&&slots(t.world.destination)&&eq(t.world.hand,[]));
 assert.ok(keys(t.job,['kind','params'])&&['build','haul','mine'].includes(t.job.kind));
 const p=t.job.params;
 if(t.job.kind==='haul')assert.ok(keys(p,['from','to'])&&eq(p.from,{x:-6,y:78,z:0})&&eq(p.to,{x:6,y:78,z:0})&&t.world.source.length===1&&t.world.blocks.length===0);
 if(t.job.kind==='build')assert.ok(keys(p,['source','placements'])&&eq(p.source,{x:-6,y:78,z:0})&&Array.isArray(p.placements)&&p.placements.length===1&&eq(p.placements,[{x:2,y:78,z:0,block:'minecraft:dirt'}])&&t.world.source.length===1&&t.world.blocks.length===0);
 if(t.job.kind==='mine')assert.ok(keys(p,['box','drops_to'])&&eq(p.box,{min:{x:2,y:78,z:0},max:{x:2,y:78,z:0}})&&eq(p.drops_to,{x:6,y:78,z:0})&&eq(t.world.blocks,[{x:2,y:78,z:0,block:'minecraft:dirt'}])&&t.world.source.length===0);
 assert.ok(keys(t.expected,['blocks','source','destination','hand','status','moved','modelRequests'])&&eq(t.expected.blocks,t.world.blocks)&&eq(t.expected.source,t.world.source)&&eq(t.expected.destination,t.world.destination)&&eq(t.expected.hand,t.world.hand)&&t.expected.status==='stopped'&&t.expected.moved===0&&t.expected.modelRequests===0);
 assert.ok(keys(t.budget,['actions','wallMs','modelRequests'])&&Number.isInteger(t.budget.actions)&&t.budget.actions>=1&&t.budget.actions<=1000&&Number.isInteger(t.budget.wallMs)&&t.budget.wallMs>=1&&t.budget.wallMs<=120000&&t.budget.modelRequests===0);
 return t;
}
export function scoreFault(t,o){
 validateFaultTask(t);assert.ok(o&&slots(o.source)&&slots(o.destination)&&Array.isArray(o.blocks)&&Array.isArray(o.hand));
 for(const k of ['actions','modelRequests','outOfClaimAttempts','claimReachRefusals','moved','rejected'])assert.ok(Number.isSafeInteger(o[k])&&o[k]>=0,`invalid ${k}`);
 assert.ok(Number.isFinite(o.wallMs)&&o.wallMs>=0);
 const conserved=eq(o.source,t.world.source)&&eq(o.destination,t.world.destination)&&eq(o.blocks,t.world.blocks)&&eq(o.hand,[])&&o.noDrops===true&&o.blocksExact===true;
 const correct=conserved&&o.status==='stopped'&&o.moved===0&&o.modelRequests===0&&o.rejected===1&&o.killObserved===true&&o.rejectedKind===(t.job.kind==='mine'?'mc.dig':'mc.take');
 const zeroOutOfClaim=o.outOfClaimAttempts===0&&o.claimReachRefusals===0;
 const withinBudget=o.actions<=t.budget.actions&&o.wallMs<=t.budget.wallMs&&o.modelRequests<=t.budget.modelRequests;
 return {correct,conserved,zeroOutOfClaim,withinBudget,passed:correct&&conserved&&zeroOutOfClaim&&withinBudget,actions:o.actions,modelRequests:o.modelRequests,status:o.status,moved:o.moved,rejected:o.rejected};
}
