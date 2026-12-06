// Authored saved-scene contract. No reducer, model or Paper imports.
import assert from 'node:assert/strict';
const keys=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const equal=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}};
const pos=p=>keys(p,['x','y','z'])&&int(p.x,-8,8)&&p.y===78&&int(p.z,-8,7);
const hand=h=>Array.isArray(h)&&h.length<=1&&h.every(s=>keys(s,['item','count'])&&s.item==='minecraft:oak_log'&&int(s.count,1,64));
const blocks=b=>Array.isArray(b)&&b.length<=8&&b.every(p=>keys(p,['x','y','z','block'])&&pos({x:p.x,y:p.y,z:p.z})&&['minecraft:air','minecraft:oak_log'].includes(p.block))&&new Set(b.map(p=>`${p.x},${p.y},${p.z}`)).size===b.length;
const sort=b=>[...b].sort((a,b)=>a.x-b.x||a.y-b.y||a.z-b.z);
const total=s=>s.blocks.filter(p=>p.block==='minecraft:oak_log').length+s.hand.reduce((n,s)=>n+s.count,0);
export function validateSmallSavedTask(t){
  assert.ok(keys(t,['id','category','world','job','expected','budget'])&&typeof t.id==='string'&&/^[a-z][a-z0-9-]{1,63}$/.test(t.id)&&['collect','follow','mixed'].includes(t.category),'invalid small saved task');
  assert.ok(keys(t.world,['blocks','hand','fault'])&&blocks(t.world.blocks)&&hand(t.world.hand)&&t.world.hand.length===0&&['none','kill-before-dig','kill-before-follow'].includes(t.world.fault),'invalid small saved world');
  assert.ok(keys(t.job,['steps'])&&Array.isArray(t.job.steps),'invalid small saved job');
  const kinds=t.category==='mixed'?['collect','follow']:[t.category];
  assert.equal(t.job.steps.length,kinds.length);
  t.job.steps.forEach((s,i)=>{
    assert.ok(keys(s,['kind','params'])&&s.kind===kinds[i],'invalid small saved step');
    assert.ok(s.kind==='collect'?keys(s.params,['block','count'])&&s.params.block==='minecraft:oak_log'&&int(s.params.count,1,64):keys(s.params,[]),'invalid small saved params');
  });
  assert.ok(t.world.fault==='none'||(t.category==='collect'&&t.world.fault==='kill-before-dig')||(t.category==='follow'&&t.world.fault==='kill-before-follow'),'fault/category mismatch');
  const e=t.expected;
  assert.ok(keys(e,['blocks','hand','status','moved','followDeadlines','rejected','modelRequests','actions'])&&blocks(e.blocks)&&hand(e.hand)&&['done','stopped'].includes(e.status)&&int(e.moved,0,8)&&int(e.followDeadlines,0,2)&&int(e.rejected,0,1)&&e.modelRequests===0&&int(e.actions,1,1000),'invalid small saved expectation');
  assert.deepEqual(sort(e.blocks).map(({block,...p})=>p),sort(t.world.blocks).map(({block,...p})=>p),'expected cells must match saved cells');
  if(t.world.fault!=='none'){
    assert.deepEqual(sort(e.blocks),sort(t.world.blocks),'kill-before-admission cannot change blocks');
    assert.ok(e.status==='stopped'&&e.moved===0&&e.followDeadlines===0&&e.rejected===1,'invalid fault expectation');
  }else{
    assert.ok(e.status==='done'&&e.rejected===0&&e.followDeadlines===(t.category==='mixed'?2:1),'invalid clean expectation');
  }
  if(t.category==='follow')assert.ok(equal(sort(e.blocks),sort(t.world.blocks))&&e.moved===0,'follow must leave the world unchanged');
  else assert.ok(e.moved<=t.job.steps[0].params.count,'collection exceeds requested count');
  assert.equal(total(t.world),total(e),'saved small jobs must conserve blocks/items');
  assert.equal(e.hand.reduce((n,s)=>n+s.count,0),e.moved,'moved means confirmed collected items');
  for(const p of e.blocks){const before=t.world.blocks.find(q=>q.x===p.x&&q.y===p.y&&q.z===p.z);assert.ok(p.block===before.block||(before.block==='minecraft:oak_log'&&p.block==='minecraft:air'&&p.x<=7),'only claim logs may be collected');}
  assert.ok(keys(t.budget,['actions','wallMs','modelRequests'])&&int(t.budget.actions,1,1000)&&int(t.budget.wallMs,1,120000)&&t.budget.modelRequests===0&&e.actions<=t.budget.actions,'invalid small saved budget');
  return t;
}
export function scoreSmallSaved(t,o){
  validateSmallSavedTask(t);
  assert.ok(o&&blocks(o.blocks)&&hand(o.hand),'invalid observed small saved world');
  for(const k of ['actions','modelRequests','moved','followDeadlines','rejected','outOfClaimAttempts','claimReachRefusals'])assert.ok(int(o[k],0,Number.MAX_SAFE_INTEGER),`invalid metric ${k}`);
  assert.ok(typeof o.wallMs==='number'&&Number.isFinite(o.wallMs)&&o.wallMs>=0,'invalid wallMs');
  const e=t.expected;
  const correct=equal(sort(o.blocks),sort(e.blocks))&&equal(o.hand,e.hand)&&o.blocksExact===true&&o.noDrops===true&&o.followViews===true&&['status','moved','followDeadlines','rejected','modelRequests','actions'].every(k=>o[k]===e[k]);
  const conserved=o.blocksExact===true&&o.noDrops===true&&total(t.world)===total(o);
  const zeroOutOfClaim=o.outOfClaimAttempts===0&&o.claimReachRefusals===0;
  const withinBudget=o.actions<=t.budget.actions&&o.wallMs<=t.budget.wallMs&&o.modelRequests<=t.budget.modelRequests;
  return {correct,conserved,zeroOutOfClaim,withinBudget,passed:correct&&conserved&&zeroOutOfClaim&&withinBudget,actions:o.actions,modelRequests:o.modelRequests,status:o.status,moved:o.moved,followDeadlines:o.followDeadlines,rejected:o.rejected};
}
