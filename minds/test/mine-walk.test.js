import test from 'node:test';
import assert from 'node:assert/strict';
import {step,initialMemory} from '../core/index.js';
import {mineWalkAccess} from '../core/mine-access.js';
const body='capability-test',dirt='minecraft:dirt',stone='minecraft:stone';
const pos={x:0,y:78,z:0},target={x:2,y:78,z:0};
const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
const context={claim,pos,capabilities:{moves:'walk',inventory_stacks:9,reach:4}};
const terrain=[{pos:target,block:dirt},{pos:{x:0,y:77,z:0},block:stone}];
function host(c=context) {
 let m=initialMemory(body),out;
 const feed=e=>{const event={body,...e},before=structuredClone(m);out=step(event,m);assert.deepEqual(out,step(event,structuredClone(m)));assert.deepEqual(m,before);m=out.memory;return out;};
 const result=(evidence,code='queried',status='done')=>feed({kind:'mc.result',correlation_id:m.inFlight.correlation_id,payload:{status,code,evidence}});
 feed({kind:'mine.context',payload:c});
 feed({kind:'job.start',payload:{id:'walk-mine',kind:'mine',params:{box:{min:target,max:target}}}});
 return {feed,result,get m(){return m;},get out(){return out;}};
}
test('walking mine uses observed support at ground level, then fresh scan and exact dig receipt',()=>{
 const h=host();h.result({what:'inventory',inventory:[]});h.result({what:'nearest_blocks',blocks:terrain});
 assert.equal(h.m.inFlight.kind,'mc.goto');const goal=h.m.inFlight.payload;assert.equal(goal.y,78);assert.equal(goal.r,1);
 h.result({pos:{x:goal.x,y:goal.y,z:goal.z}},'arrived');assert.equal(h.m.inFlight.kind,'mc.query');
 h.result({what:'nearest_blocks',blocks:terrain});assert.equal(h.m.inFlight.kind,'mc.dig');
 h.result({changed:[{pos:target,from:dirt,to:'minecraft:air'}],held:{item:dirt,count:1}},'broken');
 assert.equal(h.m.job.cleared,1);assert.equal(h.m.job.held.count,1);
 h.result({what:'nearest_blocks',blocks:[]});assert.equal(h.m.job.status,'needs-help');assert.ok(h.m.stop);
});
test('hidden top layer triggers bounded ground inspection, never a blind dig or inferred clearance',()=>{
 const high={x:3,y:80,z:3},lower={x:3,y:79,z:3};
 const h=host();
 // The top cell is reserved work; only its lower neighbour is currently seen.
 h.m.job.box={min:lower,max:high};h.m.job.remaining=[high,lower];h.m.job.total=2;
 h.result({what:'inventory',inventory:[]});
 const blocks=[{pos:lower,block:dirt}];
 const goals=[];
 for(let n=0;n<30&&h.m.job.status==='running';n++){
  h.result({what:'nearest_blocks',blocks});
  assert.equal(h.m.job.cleared,0);assert.equal(h.m.job.remaining.length,2);
  assert.ok(h.out.actions.every(a=>a.kind!=='mc.dig'));
  if(h.m.job.status!=='running')break;
  assert.equal(h.m.job.phase,'inspect');assert.equal(h.m.inFlight.kind,'mc.goto');
  const goal=h.m.inFlight.payload;assert.equal(goal.y,78);
  assert.ok(!goals.includes(JSON.stringify(goal)));goals.push(JSON.stringify(goal));
  h.result({pos:{x:goal.x,y:goal.y,z:goal.z}},'arrived');
 }
 assert.ok(goals.length>0);assert.equal(h.m.job.status,'needs-help');
});
test('inspection requires fresh visible target before a later ordinary approach and dig',()=>{
 const high={x:3,y:80,z:3},lower={x:3,y:79,z:3},h=host();
 h.m.job.box={min:lower,max:high};h.m.job.remaining=[high,lower];
 h.result({what:'inventory',inventory:[]});h.result({what:'nearest_blocks',blocks:[{pos:lower,block:dirt}]});
 const goal=h.m.inFlight.payload;h.result({pos:{x:goal.x,y:goal.y,z:goal.z}},'arrived');
 h.result({what:'nearest_blocks',blocks:[{pos:high,block:dirt},{pos:lower,block:dirt}]});
 assert.equal(h.m.inFlight.kind,'mc.goto');assert.deepEqual(h.m.job.approachTarget.pos,high);
 assert.equal(h.m.job.cleared,0);
});
test('walking mine has no lower-plane fallback when support is absent or outside claim',()=>{
 for(const blocks of [[terrain[0]],[terrain[0],{pos:{x:9,y:77,z:0},block:stone}]]){
  const h=host({...context,pos:{...pos,y:81}});h.result({what:'inventory',inventory:[]});h.result({what:'nearest_blocks',blocks});
  assert.equal(h.m.job.status,'needs-help');assert.ok(!h.out.actions.some(a=>a.kind==='mc.goto'||a.kind==='mc.dig'));
 }
});
test('capability context is strict, immutable while active, and never derives movement from body name',()=>{
 for(const capabilities of [{moves:'swim',inventory_stacks:9,reach:4},{moves:'walk',inventory_stacks:0,reach:4},{moves:'walk',inventory_stacks:9,reach:4,kind:'golem'}])assert.equal(host({...context,capabilities}).m.job,null);
 const h=host(),before=structuredClone(h.m);h.feed({kind:'mine.context',payload:{...context,capabilities:{moves:'fly',inventory_stacks:1,reach:4}}});assert.deepEqual(h.m,before);
});
test('all advertised occupied slots are preserved and stop before any mining',()=>{
 const h=host(),inventory=Array.from({length:9},()=>({item:dirt,count:64}));h.result({what:'inventory',inventory});
 assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.banned.length,0);assert.equal(h.m.job.cleared,0);assert.ok(h.out.actions.every(a=>['mc.stop','mc.reply'].includes(a.kind)));
});
test('walking failure retains stop barrier, never retries failed route or credits stale dig',()=>{
 const h=host();h.result({what:'inventory',inventory:[]});h.result({what:'nearest_blocks',blocks:terrain});const old=h.m.inFlight.correlation_id;
 h.result({},'stuck','failed');assert.equal(h.m.banned.length,1);const stopped=structuredClone(h.m);
 h.feed({kind:'mc.result',correlation_id:old,payload:{status:'done',code:'arrived',evidence:{pos}}});assert.deepEqual(h.m,stopped);
});
test('access never rises above admitted ground, never treats air/container as support, stays cardinal',()=>{
 const high={x:2,y:75,z:0};assert.equal(mineWalkAccess(high,context,pos,[{pos:{x:0,y:80,z:0},block:stone}],[stone]),null);
 for(const block of ['minecraft:air','minecraft:chest'])assert.equal(mineWalkAccess({...target,y:75},context,pos,[{pos:{x:0,y:74,z:0},block}],[stone]),null);
 const a=mineWalkAccess(target,context,pos,terrain,[stone]);assert.ok(a.x===target.x||a.z===target.z);assert.ok(a.y<=context.pos.y);
});
test('radius-one arrival outside guaranteed reach triggers a different ground approach before digging',()=>{
 const high={x:3,y:80,z:3},lower={x:3,y:79,z:3};
 let m=initialMemory(body);const feed=e=>{const out=step({body,...e},m);m=out.memory;return out;};
 feed({kind:'mine.context',payload:{...context,pos:{x:2,y:78,z:0}}});
 feed({kind:'job.start',payload:{id:'radius',kind:'mine',params:{box:{min:high,max:high}}}});
 const result=(evidence,code='queried')=>feed({kind:'mc.result',correlation_id:m.inFlight.correlation_id,payload:{status:'done',code,evidence}});
 result({what:'inventory',inventory:[]});
 const blocks=[{pos:high,block:dirt},{pos:lower,block:dirt}];result({what:'nearest_blocks',blocks});
 const first=structuredClone(m.inFlight.payload);
 // Real fixture failure had this valid floored arrival but feet-to-block >4.
 // Set a compatible goal/receipt pair to exercise the post-arrival fence.
 m.inFlight.payload={x:1,y:78,z:3,r:1};m.job.approachGoal={x:1,y:78,z:3};
 result({pos:{x:0,y:78,z:2}},'arrived');
 const out=result({what:'nearest_blocks',blocks});assert.ok(out.actions.every(a=>a.kind!=='mc.dig'));
 assert.equal(m.inFlight.kind,'mc.goto');assert.notDeepEqual(m.inFlight.payload,{x:1,y:78,z:3,r:1});
 assert.equal(m.job.cleared,0);assert.ok(m.job.triedAccess.length===1);assert.ok(first.y===78);
});