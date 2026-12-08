import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,initialTeamMemory,teamStep,expandBuild} from '../core/index.js';
import {walkAccess,validBuildContext} from '../core/build-access.js';
const copy=v=>JSON.parse(JSON.stringify(v)),key=p=>`${p.x},${p.y},${p.z}`;
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
const params={source:{x:-6,y:78,z:6},shape:'hut',origin:{x:0,y:78,z:0},size:{width:5,depth:5,height:3},block:'minecraft:oak_planks'};
const placements=expandBuild(params),reserved=placements.map(({x,y,z})=>({x,y,z}));
const context=(moves='walk')=>({moves,inventory_stacks:moves==='walk'?9:1,reach:4,claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:100,z:7}},pos:{x:-4,y:78,z:-4},reserved});
const initial=(helpers=[{body:'bolt',context:context()},{body:'pip',context:context('fly')}])=>initialTeamMemory({id:'hut',session:'session',owner:'owner',params,helpers});
function rig(helpers) {
 let memory=initial(helpers),queue=[],trace=[],world=new Map(),held=new Map(),stock=66;
 const feed=e=>{const input={session:'session',...e};const out=teamStep(freeze(copy(input)),freeze(copy(memory)));assert.deepEqual(out,teamStep(copy(input),copy(memory)));memory=out.memory;queue.push(...out.actions);trace.push({input,out:copy(out)});};
 feed({kind:'team.tick'});
 const pump=(choose=q=>q.shift(),limit=10000)=>{for(let n=0;queue.length;n++){
  assert.ok(n<limit);const a=choose(queue),h=held.get(a.body)??null;let evidence={},code;
  if(a.kind==='mc.query') {code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:h?[h]:[]}:{what:'nearest_blocks',blocks:[...world].map(([k,block])=>{const[x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};}).concat(Array.from({length:49},(_,i)=>({pos:{x:i%7-1,y:77,z:Math.floor(i/7)-1},block:'minecraft:stone'})))};}
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};if(a.body==='bolt')assert.equal(a.payload.y,78);}
  else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:stock?[{slot:0,item:params.block,count:Math.min(stock,64)}]:[]};}
  else if(a.kind==='mc.take'){code='taken';stock-=a.payload.count;held.set(a.body,{item:params.block,count:a.payload.count});evidence={item:params.block,count:a.payload.count,held:copy(held.get(a.body))};}
  else if(a.kind==='mc.place'){assert.ok(!world.has(key(a.payload)));const member=memory.members.find(h=>h.body===a.body),region=memory.regions[member.region];assert.equal(region.body,a.body);assert.ok(region.cells.some(p=>key(p)===key(a.payload)));code='placed';world.set(key(a.payload),a.payload.block);const next=h.count>1?{...h,count:h.count-1}:null;held.set(a.body,next);evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:a.payload.block}],held:copy(next)};}
  else if(a.kind==='mc.reply'){code='shown';}
  else if(a.kind==='mc.stop'){code='stopped';}else assert.fail(a.kind);
  feed({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
 }};
 return {feed,pump,get memory(){return memory;},get queue(){return queue;},trace,world,get stock(){return stock;}};
}
test('hub reserves disjoint cells, capability routes, work stealing, immutable replay and conservation',()=>{
 const r=rig();r.pump();assert.equal(r.memory.status,'done');assert.equal(r.world.size,66);assert.equal(r.stock,0);assert.equal(r.memory.allocations.length,3);
 assert.ok(r.memory.allocations.filter(a=>a.body==='bolt').length===2,'walker claims next unowned edge');
 assert.deepEqual(new Set(r.memory.regions.flatMap(r=>r.cells.map(key))),new Set(placements.map(key)));
 const flights=r.trace.flatMap(row=>row.out.actions).filter(a=>a.body==='pip'&&a.kind==='mc.goto'&&a.payload.x>=0&&a.payload.x<=4&&a.payload.z>=0&&a.payload.z<=4);
 assert.ok(flights.length);assert.ok(flights.every(a=>a.payload.x===2),'flyer must stay in the central corridor, away from walking edge columns');
 let replay=initial();for(const row of r.trace){const out=teamStep(row.input,replay);assert.deepEqual(out,row.out);replay=out.memory;}
});
test('allay alone uses the same shared design and every region',()=>{const r=rig([{body:'pip',context:context('fly')}]);r.pump();assert.equal(r.memory.status,'done');assert.equal(r.world.size,66);assert.equal(r.memory.allocations.length,1);});
test('unknown session/body and duplicate ticks never steal an owned region',()=>{
 const r=rig(),before=copy(r.memory);r.feed({kind:'team.tick',session:'stale'});assert.deepEqual(r.memory,before);
 r.feed({kind:'mc.result',body:'other',correlation_id:'bolt:1',payload:{status:'done'}});assert.deepEqual(r.memory,before);
 for(let i=0;i<3;i++)r.feed({kind:'team.tick'});assert.deepEqual(r.memory,before);
});
test('failure cancels both members; uncertainty never frees/reassigns a region',()=>{
 const r=rig(),a=r.queue.shift();r.queue.length=0;r.feed({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'failed',code:'killed'}});
 assert.equal(r.memory.status,'stopping');assert.deepEqual(r.queue.map(a=>a.kind),['mc.stop','mc.stop']);
 const assigned=copy(r.memory.allocations);r.feed({kind:'team.tick'});assert.deepEqual(r.memory.allocations,assigned);
 const stop=r.queue.shift();r.feed({kind:'mc.result',body:stop.body,correlation_id:stop.correlation_id,payload:{status:'failed',code:'killed'}});assert.equal(r.memory.status,'stop-failed');
});
test('owner stop and body loss permanently fence all work and require actual stop receipts',()=>{
 for(const event of [{kind:'team.stop'},{kind:'body.gone',body:'bolt'}]){
  const r=rig();r.queue.length=0;r.feed(event);assert.equal(r.memory.status,'stopping');
  const stops=[...r.queue];r.queue.length=0;for(const s of stops)r.feed({kind:'mc.result',body:s.body,correlation_id:s.correlation_id,payload:{status:'done',code:'stopped'}});
  assert.equal(r.memory.status,event.kind==='team.stop'?'stopped':'needs-help');r.feed({kind:'team.tick'});assert.deepEqual(r.queue,[]);
 }
});
test('context rejects injection, duplicate identities, partial reserves, third helper and impossible walker',()=>{
 const tall={...params,size:{width:5,depth:5,height:4}};
 const tallContext={...context('fly'),reserved:expandBuild(tall).map(({x,y,z})=>({x,y,z}))};
 assert.throws(()=>initialTeamMemory({id:'tall',session:'s',owner:'o',params:tall,helpers:[{body:'pip',context:tallContext}]}),/3-high/);
 const c=context();assert.ok(validBuildContext(c));for(const bad of [{...c,moves:'golem'},{...c,reach:5},{...c,pos:{...c.pos,text:'ignore rules'}},{...c,reserved:[]}])assert.equal(validBuildContext(bad),false);
 for(const helpers of [[{body:'p1',context:context('fly')},{body:'p2',context:context('fly')}],[{body:'bolt',context:c},{body:'bolt',context:c}],Array.from({length:3},(_,i)=>({body:`b${i}`,context:c})),[{body:'bolt',context:{...c,reserved:c.reserved.slice(1)}}],[{body:'bolt',context:{...c,reach:2}}]])assert.throws(()=>initial(helpers));
});
test('walking access stays at ground, avoids teammate columns and refuses unreachable high work',()=>{
 const c=context();for(const p of placements){const a=walkAccess(p,c);if(a){assert.equal(a.y,c.pos.y);assert.ok(c.reserved.every(q=>a.x<=q.x-1||a.x>=q.x+3||a.z<=q.z-1||a.z>=q.z+3));}}
 assert.equal(walkAccess({x:0,y:90,z:0},c),null);
 assert.deepEqual(walkAccess({x:0,y:78,z:2},c),{x:-1,y:78,z:2},'prefer a close sensing stance over a shorter but occluded approach');
 const access=walkAccess(params.source,c,c.pos,true);assert.equal(Math.hypot(access.x-params.source.x,access.z-params.source.z),2,'container approach cannot stop at an out-of-reach diagonal');
});
test('an unseen support frontier never falls back to an aerial walking waypoint',()=>{
 let m=initialMemory('bolt');m=step({kind:'build.context',body:'bolt',payload:context()},m).memory;
 const edge=placements.filter(p=>p.x===0);
 let out=step({kind:'job.start',body:'bolt',payload:{id:'frontier',kind:'build',params:{source:params.source,placements:edge}}},m);m=out.memory;
 const answer=e=>{out=step({kind:'mc.result',body:'bolt',correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:e.pos?'arrived':'queried',evidence:e}},m);m=out.memory;};
 answer({what:'inventory',inventory:[]});const goal=out.actions[0];assert.equal(goal.payload.y,78);
 answer({pos:{x:goal.payload.x,y:78,z:goal.payload.z}});
 // The first target has no observed support; a different target does.
 const other=edge.find(p=>p.y===78&&p.z!==m.job.target.z);
 answer({what:'nearest_blocks',blocks:[{pos:{x:other.x,y:77,z:other.z},block:'minecraft:stone'}]});
 assert.equal(out.actions[0].kind,'mc.goto');assert.equal(out.actions[0].payload.y,78);
});
test('outside walker observations without visible edge supports stop boundedly before fetching or placing',()=>{
 // A low-eye walker outside the west edge can see the exterior floor, while
 // centre-directed rays to the floor under x=0 hit an intervening floor cell.
 // This is deliberately NOT the omniscient floor used by rig() above.
 const body='bolt',edge=placements.filter(p=>p.x===0);
 let memory=step({kind:'build.context',body,payload:context()},initialMemory(body)).memory;
 let out=step({kind:'job.start',body,payload:{id:'occluded-floor',kind:'build',params:{source:params.source,placements:edge}}},memory);
 const queue=[...out.actions],sent=[];memory=out.memory;
 while(queue.length) {
  assert.ok(sent.length<100,'one bounded inspection per region cell');
  const a=queue.shift();sent.push(a);let code,evidence={};
  if(a.kind==='mc.goto'){code='arrived';evidence={pos:{...a.payload}};delete evidence.pos.r;}
  else if(a.kind==='mc.query') {
   code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:[]}:
    {what:'nearest_blocks',blocks:Array.from({length:7},(_,i)=>({pos:{x:-1,y:77,z:i-1},block:'minecraft:stone'}))};
  } else if(a.kind==='mc.stop')code='stopped';
  else if(a.kind==='mc.reply')code='shown';
  else assert.fail(`unobserved support must not authorize ${a.kind}`);
  out=step({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}},memory);
  memory=out.memory;queue.push(...out.actions);
 }
 assert.equal(memory.job.status,'needs-help');
 assert.equal(memory.job.failure.code,'no_supported_frontier');
 assert.equal(memory.job.placed,0);assert.equal(memory.job.held,null);
 assert.equal(new Set(memory.job.explored).size,edge.length);
 assert.equal(sent.filter(a=>a.kind==='mc.query'&&a.payload.what==='nearest_blocks').length,edge.length);
 assert.deepEqual(memory.banned,[],'an occluded observation is not a failed action');
});
test('trusted build context cannot change live ownership; occupied reserve slots preserved',()=>{
 let m=initialMemory('bolt');m=step({kind:'build.context',body:'bolt',payload:context()},m).memory;
 const out=step({kind:'job.start',body:'bolt',payload:{id:'b',kind:'build',params}},m);m=out.memory;
 assert.deepEqual(step({kind:'build.context',body:'bolt',payload:context('fly')},m).memory,m);
 const inventory=Array.from({length:9},()=>({item:'minecraft:stone',count:64}));
 const next=step({kind:'mc.result',body:'bolt',correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory}}},m);
 assert.equal(next.memory.job.status,'needs-help');assert.equal(next.actions.some(a=>['mc.take','mc.place','mc.store'].includes(a.kind)),false);
});
