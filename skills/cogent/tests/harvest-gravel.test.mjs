import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../harvest-gravel.js';
function setup(params = {}) {
  const pos = { x:2,y:64,z:0 };
  const o = { task:{ id:'gravel-1', params, deadlineAt:61000 }, app:'minecraft', body:'h_1',
    world:'world-a', expectedOwner:'p_owner', custodyEpoch:'custody-a', claimEpoch:'claim-a',
    owner:{ player:'p_owner',online:true,stop_epoch:'stop-a',presence_epoch:'presence-a' },
    own:{ pos:{ x:0,y:64,z:0 } }, claim:{ min:{ x:-10,y:60,z:-10 },max:{ x:10,y:80,z:10 } },
    now:1000,observedAt:1000,sequence:1,truncated:false,
    observedBlocks:[{ pos, name:'minecraft:gravel',breakable:true,protected:false,supportsBuild:false,reachable:true },
      { pos:{ ...pos,y:65 }, name:'minecraft:air' }] };
  const m = {};
  const witness = () => { o.blockObservation={at:o.observedAt,sequence:o.sequence,world:o.world,owner:o.owner.player,body:o.body,custodyEpoch:o.custodyEpoch}; };
  witness();
  const tick = () => { o.sequence++; o.now++; o.observedAt=o.now; witness(); return policy(o,m); };
  const receipt = act => ({ tag:act.tag,status:'done',code:'broken',note:'broken',evidence:{ changed:[{ pos,from:'minecraft:gravel',to:'minecraft:air' }],held:null } });
  return { o,m,tick,receipt };
}
test('finite exact-target success and terminal duplicate receipts cannot replay', () => {
  const s=setup(), act=s.tick().act;
  assert.equal(act?.kind,'dig'); assert.equal(act.expectedBlock,'minecraft:gravel');
  s.o.act=s.receipt(act); assert.deepEqual(s.tick(),{ done:true });
  assert.deepEqual(s.tick(),{ done:true }); assert.equal(s.m.work,1);
});
for (const [label,change,error] of [
  ['no gravel',s=>s.o.observedBlocks=[],/none_found/],
  ['stale',s=>{s.o.observedAt=-10000;},/stale/],
  ['future',s=>{s.o.observedAt=10000;},/stale/],
  ['foreign owner',s=>s.o.owner.player='p_other',/custody/],
  ['missing world',s=>delete s.o.world,/unsupported/],
  ['protected',s=>s.o.observedBlocks[0].protected=true,/none_found/],
  ['build support',s=>s.o.observedBlocks[0].supportsBuild=true,/none_found/],
  ['unknown support',s=>delete s.o.observedBlocks[0].supportsBuild,/none_found/],
  ['falling column',s=>s.o.observedBlocks[1].name='minecraft:gravel',/none_found/],
  ['unknown overhead',s=>s.o.observedBlocks.pop(),/none_found/],
  ['unreachable',s=>s.o.observedBlocks[0].reachable=false,/none_found/],
  ['outside claim',s=>s.o.claim.max.x=1,/none_found/],
  ['missing claim',s=>delete s.o.claim,/not_in_claim/],
  ['standing support',s=>s.o.own.pos.x=2,/none_found/],
  ['truncated',s=>s.o.truncated=true,/unsafe/],
  ['deadline',s=>s.o.task.deadlineAt=1000,/deadline/],
  ['unknown effect',s=>s.o.outcomeUnknown=true,/unknown/],
  ['offline',s=>s.o.owner.online=false,/custody/],
  ['bad count',s=>s.o.task.params.count=33,/invalid_params/],
]) test(`refuses ${label} before effect`,()=>{
  const s=setup(); change(s);
  const result=policy(s.o,s.m); assert.match(result.failed,error); assert.equal(result.act,undefined);
});
for (const [label,change] of [
  ['Stop',s=>s.o.owner.stop_epoch='stop-b'], ['explicit Stop',s=>s.o.stop=true],
  ['presence ABA',s=>s.o.owner.presence_epoch='presence-b'], ['offline',s=>s.o.owner.online=false],
  ['world',s=>s.o.world='world-b'], ['custody',s=>s.o.custodyEpoch='custody-b'],
  ['claim revision',s=>s.o.claimEpoch='claim-b'], ['claim revoked',s=>s.o.claim.max.x=1],
  ['deadline',s=>s.o.now=62000], ['task',s=>s.o.task.id='new-task'],
]) test(`${label} while pending permanently fences late receipt`,()=>{
  const s=setup(),act=s.tick().act; assert.ok(act); change(s);
  s.o.act=s.receipt(act); const result=s.tick(); assert.match(result.failed,/outcome_unknown/);
  s.o.owner.stop_epoch='stop-a'; s.o.now=1002;
  assert.deepEqual(s.tick(),result); assert.ok(s.m.pending); assert.equal(s.m.completed,undefined);
});
test('wrong/duplicate/late tags never settle a new pending dig; bounded exhaustion',()=>{
  const s=setup({ maxTicks:3 }); const act=s.tick().act; assert.ok(act);
  s.o.act={ ...s.receipt(act),tag:'foreign' }; assert.deepEqual(s.tick(),{});
  assert.deepEqual(s.tick(),{}); assert.match(s.tick().failed,/outcome_unknown.*exhausted/);
  s.o.act=s.receipt(act); assert.match(s.tick().failed,/exhausted/);
});
for(const mutate of [r=>delete r.evidence,r=>r.evidence.changed[0].from='minecraft:stone',
  r=>r.evidence.changed[0].pos={x:9,y:64,z:0},r=>r.status='running',r=>{r.status='timed_out';r.code='deadline';r.evidence={};}])
  test('uncertain/contradictory terminal evidence retains unknown without retry',()=>{
    const s=setup(),act=s.tick().act; s.o.act=s.receipt(act); mutate(s.o.act);
    const result=s.tick(); assert.match(result.failed,/outcome_unknown/); assert.deepEqual(s.tick(),result);
  });
test('fresh sequence required; saved memory alone never authorizes another target',()=>{
  const s=setup(); assert.ok(s.tick().act);
  assert.match(policy(s.o,s.m).failed,/outcome_unknown.*stale/);
});
test('work exhaustion is not success; consumed target cannot be harvested again',()=>{
  const s=setup({ count:2,maxWork:1 }); const act=s.tick().act;
  s.o.act=s.receipt(act); assert.deepEqual(s.tick(),{});
  assert.match(s.tick().failed,/exhausted/); assert.equal(s.m.work,1);
});
test('two distinct fresh gravel targets succeed, never issue twice for old receipt',()=>{
  const s=setup({count:2}); const act=s.tick().act; s.o.act=s.receipt(act); s.tick();
  const b=s.o.observedBlocks[0]; b.pos={x:3,y:64,z:0}; s.o.observedBlocks[1].pos={x:3,y:65,z:0};
  const second=s.tick().act; assert.ok(second); assert.notEqual(second.tag,act.tag);
  assert.deepEqual(s.tick(),{}); // duplicate old receipt
  s.o.act={...s.receipt(second),evidence:{changed:[{pos:b.pos,from:'minecraft:gravel',to:'minecraft:air'}],held:null}};
  assert.deepEqual(s.tick(),{done:true}); assert.equal(s.m.work,2);
});
for (const [field,value] of [['world','foreign'],['owner','p_other'],['body','h_other'],['custodyEpoch','old'],['at',0],['sequence',0]])
  test(`foreign/stale block observation ${field} refuses`,()=>{
    const s=setup(); s.o.blockObservation[field]=value;
    assert.match(policy(s.o,s.m).failed,/stale_or_foreign/);
  });
test('per-act deadline expires before task deadline; late done cannot revive',()=>{
  const s=setup(),act=s.tick().act;
  s.o.now=12000; s.o.act=s.receipt(act);
  assert.match(s.tick().failed,/outcome_unknown.*pending dig expired/);
  assert.match(s.tick().failed,/outcome_unknown/);
});
