import test from 'node:test';
import assert from 'node:assert/strict';
import {step,initialMemory} from '../core/index.js';
const body='mine-test',p={x:0,y:78,z:0},dirt='minecraft:dirt';
const box={min:p,max:p},claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
const clone=v=>JSON.parse(JSON.stringify(v));
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);for(const x of Object.values(v))freeze(x);}return v;};
function host(params={box,drops_to:{x:5,y:78,z:0}}){
 let m=initialMemory(body),last;
 const feed=e=>{e={body,...e};const before=clone(m),event=freeze(clone(e)),input=freeze(clone(m));const a=step(event,input);assert.deepEqual(a,step(event,input));assert.deepEqual(m,before);m=a.memory;last=a;return a;};
 feed({kind:'mine.context',payload:{claim,pos:{x:0,y:79,z:0}}});
 feed({kind:'job.start',payload:{id:'mine',kind:'mine',params}});
 const result=(e,code='queried',status='done')=>feed({kind:'mc.result',correlation_id:m.inFlight.correlation_id,payload:{status,code,evidence:e}});
 return {feed,result,get m(){return m;},get out(){return last;}};
}
const start=h=>h.result({what:'inventory',inventory:[]});
const scan=(h,extra=[])=>{
 const evidence={what:'nearest_blocks',blocks:[{pos:p,block:dirt},...extra]};
 h.result(evidence);
 if(h.m.job.phase==='approach'&&h.m.job.status==='running'){const goal=h.m.inFlight.payload;h.result({pos:{x:goal.x,y:goal.y,z:goal.z}},'arrived');h.result(evidence);}
};
const dug=h=>h.result({changed:[{pos:p,from:dirt,to:'minecraft:air'}],held:{item:dirt,count:1}},'broken');
test('mine: full receipt-driven path deposits exact drops, pure frozen twice execution',()=>{
 const h=host();start(h);scan(h);assert.equal(h.m.inFlight.kind,'mc.dig');dug(h);
 assert.equal(h.m.job.cleared,1);assert.equal(h.m.job.stored,0);
 h.result({what:'nearest_blocks',blocks:[]});assert.equal(h.m.inFlight.kind,'mc.goto');
 h.result({pos:{x:5,y:79,z:0}},'arrived');assert.equal(h.m.inFlight.kind,'mc.store');
 h.result({item:dirt,count:1,held:null},'stored');assert.equal(h.m.job.status,'done');assert.equal(h.m.job.stored,1);
});
for(const block of ['minecraft:lava','minecraft:water','minecraft:chest','minecraft:barrel','minecraft:red_shulker_box','minecraft:ender_chest','minecraft:crafter','minecraft:decorated_pot'])test(`mine: asks before adjacent ${block}`,()=>{
 const h=host();start(h);scan(h,[{pos:{...p,x:1},block}]);assert.equal(h.m.job.status,'needs-help');assert.ok(h.out.actions.some(a=>a.kind==='mc.reply'&&a.payload.text.includes('?')));assert.ok(!h.out.actions.some(a=>a.kind==='mc.dig'));
});
test('mine: missing scan cells are unknown, never inferred air',()=>{const h=host();start(h);h.result({what:'nearest_blocks',blocks:[]});assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.job.cleared,0);});
test('mine: absent, malformed and contradictory evidence fails closed; bans persist and stop fences new jobs',()=>{
 for(const evidence of [{},{what:'nearest_blocks',blocks:[{pos:p,block:dirt},{pos:p,block:dirt}]}]){
  const h=host();start(h);h.result(evidence);assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.banned.length,1);const stopped=clone(h.m);
  h.feed({kind:'job.start',payload:{id:'next',kind:'mine',params:{box}}});assert.deepEqual(h.m,stopped);
  h.feed({kind:'mc.result',correlation_id:h.m.stop.correlation_id,payload:{status:'failed',code:'timeout'}});assert.ok(h.m.stop);
 }
 const h=host();start(h);scan(h);h.result({changed:[{pos:p,from:dirt,to:'minecraft:air'}],held:{item:dirt,count:2}},'broken');assert.equal(h.m.job.cleared,0);assert.equal(h.m.job.status,'needs-help');
});
test('mine: rejects malformed boxes, destination in box or outside claim, caps clipped volume',()=>{
 for(const params of [{box:{min:p,max:{...p,x:-1}}},{box,drops_to:p},{box,drops_to:{...p,x:9}},{box:{min:p,max:{x:7,y:80,z:7}}},{box,extra:1}]){const h=host(params);assert.equal(h.m.job,null);assert.deepEqual(h.out.actions,[]);}
});
test('mine: clipping notification precedes reads/digs; no context cannot start',()=>{
 const h=host({box:{min:{x:6,y:78,z:0},max:{x:9,y:78,z:0}}});assert.equal(h.m.job.total,2);assert.match(h.out.actions[0].payload.text,/clipped.*claim/);assert.equal(h.m.job.box.max.x,7);
 assert.deepEqual(step({kind:'job.start',body,payload:{id:'x',kind:'mine',params:{box}}},initialMemory(body)).actions,[]);
});
test('mine: occupied hand preserved; stale/wrong-body/duplicate receipts do not advance',()=>{
 const h=host(),old=h.m.inFlight.correlation_id;
 const before=clone(h.m);h.feed({kind:'mc.result',body:'other',correlation_id:old,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});assert.deepEqual(h.m,before);
 h.result({what:'inventory',inventory:[{item:dirt,count:1}]});assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.job.cleared,0);
 const stopped=clone(h.m);h.feed({kind:'mc.result',correlation_id:old,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});assert.deepEqual(h.m,stopped);
});
test('mine: body loss permanently fences work; another job kind cannot steal active task',()=>{
 const h=host();const before=clone(h.m);h.feed({kind:'job.start',payload:{id:'haul',kind:'haul',params:{from:p,to:{...p,x:2}}}});assert.deepEqual(h.m,before);
 h.feed({kind:'body.gone'});assert.equal(h.m.available,false);h.feed({kind:'job.start',payload:{id:'next',kind:'mine',params:{box}}});assert.deepEqual(h.out.actions,[]);
});
test('mine: mid-dig state hazard stops before more work; failed stop retains barrier',()=>{
 const h=host();start(h);scan(h);assert.equal(h.m.inFlight.kind,'mc.dig');
 h.feed({kind:'mc.state',payload:{pos:{x:0,y:81,z:0},scan:[{pos:{...p,x:1},block:'minecraft:water'}]}});
 assert.equal(h.m.job.status,'needs-help');assert.ok(h.m.stop);assert.deepEqual(h.out.actions.map(a=>a.kind),['mc.stop','mc.reply']);
});
test('mine: false arrival and overhead outside claim stop without mutation',()=>{
 const h=host();start(h);h.result({what:'nearest_blocks',blocks:[{pos:p,block:dirt}]});
 h.result({pos:{x:2,y:81,z:0}},'arrived');assert.equal(h.m.job.status,'needs-help');
 const high={x:0,y:319,z:0},v=host({box:{min:high,max:high}});start(v);v.result({what:'nearest_blocks',blocks:[{pos:high,block:dirt}]});
 assert.equal(v.m.job.status,'needs-help');assert.ok(!v.out.actions.some(a=>a.kind==='mc.goto'));
});
test('mine: pre-dig state scan hazards are respected even if query misses them',()=>{
 const h=host();start(h);h.feed({kind:'mc.state',payload:{pos:{x:0,y:79,z:0},scan:[{pos:{...p,x:1},block:'minecraft:lava'}]}});scan(h);assert.equal(h.m.job.status,'needs-help');
});
test('mine: plain and bounded stateful block observations reach the same dig',()=>{
 for(const fields of [{},{state:'x'},{state:'x'.repeat(512)}]) {
  const h=host();start(h);const blocks=[{pos:p,block:dirt,...fields}];
  h.feed({kind:'mc.state',payload:{pos:{x:0,y:79,z:0},scan:[{pos:p,block:dirt}]}});
  assert.deepEqual(h.m.observation.scan,[{pos:p,block:dirt}]);
  h.result({what:'nearest_blocks',blocks});const goal=h.m.inFlight.payload;
  h.result({pos:{x:goal.x,y:goal.y,z:goal.z}},'arrived');h.result({what:'nearest_blocks',blocks});
  assert.equal(h.m.inFlight.kind,'mc.dig');assert.deepEqual(h.m.inFlight.payload,{...p,expectedBlock:dirt});
 }
});
test('mine: query-only state is rejected in pushed observations',()=>{
 for(const state of ['x','x'.repeat(512)]) {
  const h=host();start(h);const before=clone(h.m);
  h.feed({kind:'mc.state',payload:{pos:{x:0,y:79,z:0},scan:[{pos:p,block:dirt,state}]}});
  assert.deepEqual(h.m,before);
 }
});
test('mine: invalid state and unknown row keys fail closed in query and state scans',()=>{
 for(const fields of [{state:''},{state:'x'.repeat(513)},{state:null},{state:1},{state:false},{state:{}},{state:[]},{extra:true},{state:'x',extra:true}]) {
  const h=host();start(h);const blocks=[{pos:p,block:dirt,...fields}],before=clone(h.m);
  h.feed({kind:'mc.state',payload:{pos:{x:0,y:79,z:0},scan:blocks}});assert.deepEqual(h.m,before);
  h.result({what:'nearest_blocks',blocks});assert.equal(h.m.job.status,'needs-help');assert.ok(h.m.stop);
  assert.ok(!h.out.actions.some(a=>a.kind==='mc.dig'));
 }
});
test('mine: stateful chest still fences query, cached scan and active dig',()=>{
 const chest={pos:{...p,x:1},block:'minecraft:chest',state:'minecraft:chest[facing=north,type=single,waterlogged=false]'};
 for(const phase of ['query','cached','dig']) {
  const h=host();start(h);
  if(phase==='query')scan(h,[chest]);
  else {
   if(phase==='dig')scan(h);
   h.feed({kind:'mc.state',payload:{pos:{x:0,y:81,z:0},scan:[{pos:chest.pos,block:chest.block}]}});
   if(phase==='cached')scan(h);
  }
  assert.equal(h.m.job.status,'needs-help');assert.ok(h.m.stop);
  assert.ok(!h.out.actions.some(a=>a.kind==='mc.dig'));
  assert.match(h.out.actions.find(a=>a.kind==='mc.reply').payload.text,/container/);
 }
});
