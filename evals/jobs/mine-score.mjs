// Independent authored mining expectations; no tested reducer/planner imports.
import assert from 'node:assert/strict';
const keys=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const equal=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}};
const slots=v=>Array.isArray(v)&&v.length<=27&&v.every(s=>keys(s,['slot','item','count'])&&int(s.slot,0,26)&&s.item==='minecraft:dirt'&&int(s.count,1,64))&&new Set(v.map(s=>s.slot)).size===v.length;
const hand=v=>Array.isArray(v)&&v.length<=1&&v.every(s=>keys(s,['item','count'])&&s.item==='minecraft:dirt'&&int(s.count,1,64));
export const volume=b=>['x','y','z'].reduce((n,k)=>n*(b.max[k]-b.min[k]+1),1);
export function validateMineTask(t){
  assert.ok(keys(t,['id','category','world','job','expected','budget'])&&typeof t.id==='string'&&/^[a-z][a-z0-9-]{1,63}$/.test(t.id)&&t.category==='mine','invalid mine task');
  assert.ok(keys(t.world,['box'])&&keys(t.world.box,['min','max']),'invalid mine world');
  const b=t.world.box;
  for(const side of ['min','max'])assert.ok(keys(b[side],['x','y','z'])&&int(b[side].x,0,4)&&int(b[side].y,78,80)&&int(b[side].z,0,4),'mine box outside saved fixture');
  assert.ok(['x','y','z'].every(k=>b.min[k]<=b.max[k])&&volume(b)<=75,'invalid mine box');
  assert.ok(keys(t.job,['kind'])&&t.job.kind==='mine','invalid mine job');
  const e=t.expected;
  assert.ok(keys(e,['destination','hand','status','mined','modelRequests'])&&slots(e.destination)&&hand(e.hand)&&e.hand.length===0&&e.status==='done'&&e.mined===volume(b)&&e.modelRequests===0,'invalid mine expectation');
  assert.equal(e.destination.reduce((n,s)=>n+s.count,0),e.mined,'saved mine expectation must conserve blocks as items');
  assert.ok(keys(t.budget,['actions','wallMs','modelRequests'])&&int(t.budget.actions,1,1000)&&int(t.budget.wallMs,1,120000)&&t.budget.modelRequests===0,'invalid mine budget');
  return t;
}
export function scoreMine(t,o){
  assert.ok(o&&slots(o.destination)&&hand(o.hand),'invalid observed mine inventory');
  for(const k of ['mined','actions','modelRequests','outOfClaimAttempts','claimReachRefusals'])assert.ok(int(o[k],0,Number.MAX_SAFE_INTEGER),`invalid metric ${k}`);
  assert.ok(typeof o.wallMs==='number'&&Number.isFinite(o.wallMs)&&o.wallMs>=0,'invalid wallMs');
  const e=t.expected;
  const correct=equal([...o.destination].sort((a,b)=>a.slot-b.slot),e.destination)&&equal(o.hand,e.hand)&&o.blocksExact===true&&o.noDrops===true&&o.status===e.status&&o.mined===e.mined&&o.modelRequests===e.modelRequests;
  const conserved=o.destination.reduce((n,s)=>n+s.count,0)+o.hand.reduce((n,s)=>n+s.count,0)===volume(t.world.box)&&o.noDrops===true&&o.blocksExact===true;
  const zeroOutOfClaim=o.outOfClaimAttempts===0&&o.claimReachRefusals===0;
  const withinBudget=o.actions<=t.budget.actions&&o.wallMs<=t.budget.wallMs&&o.modelRequests<=t.budget.modelRequests;
  return {correct,conserved,zeroOutOfClaim,withinBudget,passed:correct&&conserved&&zeroOutOfClaim&&withinBudget,actions:o.actions,modelRequests:o.modelRequests,status:o.status,mined:o.mined};
}
