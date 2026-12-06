import {test} from 'node:test';
import assert from 'node:assert/strict';
import {step,initialMemory,expandBuild} from '../core/index.js';
const source={x:-6,y:78,z:0},block='minecraft:oak_planks',params={source,placements:[{x:0,y:78,z:0,block},{x:1,y:78,z:0,block}]};
const clone=v=>JSON.parse(JSON.stringify(v));
function reach(phase) {
 let m=initialMemory('pip'),queue=[];
 const feed=e=>{const out=step(e,m);m=out.memory;queue.push(...out.actions);return out;};
 feed({kind:'job.start',body:'pip',payload:{id:'a',kind:'build',params}});
 for(let i=0;i<100;i++){
  const a=queue.shift();assert.ok(a);if(m.job.phase===phase)return {a,m,feed,get memory(){return m;}};
  let evidence,code;
  if(a.kind==='mc.goto'){code='arrived';const{x,y,z}=a.payload;evidence={pos:{x,y,z}};}
  else if(a.kind==='mc.query'){code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:[]}:{what:'nearest_blocks',blocks:[{pos:{x:0,y:77,z:0},block:'minecraft:stone'}]};}
  else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:[{slot:0,item:block,count:2}]};}
  else if(a.kind==='mc.take'){code='taken';evidence={item:block,count:2,held:{item:block,count:2}};}
  else assert.fail(a.kind);
  feed({kind:'mc.result',body:'pip',correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
 }assert.fail('phase not reached');
}
for(const items of [[null],[{slot:0,item:block,count:0}],[{slot:0,item:block,count:1},{slot:0,item:block,count:1}]])test(`malformed container cannot crash reducer: ${JSON.stringify(items)}`,()=>{
 const r=reach('view');assert.doesNotThrow(()=>r.feed({kind:'mc.result',body:'pip',correlation_id:r.a.correlation_id,payload:{status:'done',code:'container_viewed',evidence:{items}}}));
 assert.equal(r.memory.job.status,'needs-help');assert.ok(r.memory.stop);
});
test('receipt-injected held coordinates cannot redirect store or enter memory',()=>{
 const r=reach('take');const out=r.feed({kind:'mc.result',body:'pip',correlation_id:r.a.correlation_id,payload:{status:'done',code:'taken',evidence:{item:block,count:2,held:{item:block,count:2,x:100,y:78,z:100}}}});
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.held,null);assert.ok(!out.actions.some(a=>a.kind==='mc.store'));
});
test('impossible diagonal arrival rejected while valid floored negative cells accepted',()=>{
 const r=reach('target-high'),g=r.a.payload;
 r.feed({kind:'mc.result',body:'pip',correlation_id:r.a.correlation_id,payload:{status:'done',code:'arrived',evidence:{pos:{x:g.x+1,y:g.y+1,z:g.z+1}}}});
 assert.equal(r.memory.job.status,'needs-help');
 const s=reach('target-high'),h=s.a.payload;
 s.feed({kind:'mc.result',body:'pip',correlation_id:s.a.correlation_id,payload:{status:'done',code:'arrived',evidence:{pos:{x:h.x-1,y:h.y,z:h.z}}}});
 assert.equal(s.memory.job.status,'running');
});
test('plain material palette rejects unsupported oriented/stateful/reference-unsupported IDs',()=>{
 for(const b of ['minecraft:bricks','minecraft:stone_bricks','minecraft:sand','minecraft:oak_stairs','minecraft:chest'])assert.throws(()=>expandBuild({source,placements:[{x:0,y:78,z:0,block:b}]}));
});
test('contradictory placement never advances completion and successful duplicate cannot revive it',()=>{
 const r=reach('place'),before=clone(r.memory);
 const event={kind:'mc.result',body:'pip',correlation_id:r.a.correlation_id,payload:{status:'done',code:'placed',evidence:{changed:[{pos:{x:0,y:78,z:0},from:'minecraft:air',to:block}],held:null}}};
 r.feed(event);assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.placed,0);assert.deepEqual(r.memory.job.completed,before.job.completed);
 r.feed(event);assert.equal(r.memory.job.placed,0);assert.ok(r.memory.stop);
});
