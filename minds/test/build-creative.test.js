import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,expandBuild} from '../core/index.js';
import {validBuildContext} from '../core/build-access.js';
const body='pip',block='minecraft:oak_planks',other='minecraft:stone';
const origin={x:0,y:78,z:0},source={x:-6,y:78,z:6};
const cells=[{...origin,block},{x:1,y:78,z:0,block:other},{x:1,y:79,z:0,block}];
const clone=structuredClone,key=p=>`${p.x},${p.y},${p.z}`;
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
const context=(moves='fly')=>({moves,inventory_stacks:1,reach:4,
 claim:{min:{x:-8,y:0,z:-8},max:{x:8,y:100,z:8}},pos:{x:-4,y:78,z:-4},
 reserved:cells.map(({x,y,z})=>({x,y,z})),creative:true});
function rig(params={placements:cells},options={}) {
 let memory=initialMemory(body);const queue=[],sent=[],trace=[],world=new Map(options.world??[]);
 const feed=e=>{const before=clone(memory),out=step(freeze(clone(e)),freeze(clone(memory)));
  assert.deepEqual(out,step(clone(e),clone(memory)));assert.deepEqual(memory,before);
  memory=out.memory;queue.push(...out.actions);trace.push({event:clone(e),out:clone(out)});return out;};
 if(options.context!==null)feed({kind:'build.context',body,payload:options.context??context()});
 const initial=clone(memory);
 feed({kind:'job.start',body,payload:{id:'creative',kind:'build',params}});
 const pump=()=>{for(let n=0;queue.length;n++) {
  assert.ok(n<150,'bounded build execution');const a=queue.shift();sent.push(a);
  let code,evidence={};
  if(a.kind==='mc.reply')continue;
  if(a.kind==='mc.query') {
   code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:options.inventory??[]}:
    {what:'nearest_blocks',blocks:[...world].map(([k,block])=>{const[x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};})
     .concat(options.supports??[{pos:{x:0,y:77,z:0},block:other},{pos:{x:1,y:77,z:0},block:other}])};
  } else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
  else if(a.kind==='mc.place') {
   assert.ok(!world.has(key(a.payload)),'do not overwrite');
   code='placed';evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:a.payload.block}],held:clone(options.inventory?.[0]??null)};
   world.set(key(a.payload),a.payload.block);
  } else if(a.kind==='mc.stop')code='stopped';
  else assert.fail(`creative must never use a chest: ${a.kind}`);
  const result=options.result?.(a,{status:'done',code,evidence})??{status:'done',code,evidence};
  feed({kind:'mc.result',body,correlation_id:a.correlation_id,payload:result});
 }};
 return {feed,pump,queue,sent,trace,world,initial,get memory(){return memory;}};
}

test('expandBuild source omission/null requires trusted literal true and retains strict supplied-source validation',()=>{
 for(const params of [{placements:cells},{source:null,placements:cells}]) {
  for(const creative of [undefined,false,1,'true',{},[]])assert.throws(()=>expandBuild(params,{creative}));
  assert.deepEqual(expandBuild(params,{creative:true}),cells);
 }
 for(const bad of [undefined,false,0,'',{},[],{x:0,y:78},{...source,y:78.5},{...source,extra:1}])
  assert.throws(()=>expandBuild({source:bad,placements:cells},{creative:true}),`malformed source ${JSON.stringify(bad)}`);
 assert.deepEqual(expandBuild({source,placements:cells}),expandBuild({source,placements:cells},{creative:true}));
 for(const params of [{placements:cells,creative:true},{source,placements:cells,creative:true},
  {placements:[]},{placements:[cells[0],cells[0]]},{placements:[{...origin,block:'minecraft:oak_door'}]},
  {source:origin,placements:cells},{placements:[{...origin,x:Infinity,block}]}])
  assert.throws(()=>expandBuild(params,{creative:true}));
});

test('source-less canonical order starts at native preview zero anchor, not input order or body pose',()=>{
 const placements=[{x:0,y:1,z:0,block},{x:2,y:0,z:0,block},{x:0,y:0,z:0,block},
  {x:0,y:0,z:1,block},{x:-1,y:0,z:0,block}];
 const expected=['0,0,0','-1,0,0','0,0,1','2,0,0','0,1,0'];
 assert.deepEqual(expandBuild({placements},{creative:true}).map(key),expected);
 assert.deepEqual(expandBuild({source:null,placements:[...placements].reverse()},{creative:true}).map(key),expected);
});

for(const shape of ['floor','wall','hut','pillar','pyramid'])test(`creative named ${shape} permits absent source without changing geometry`,()=>{
 const size={floor:{width:3,depth:3},wall:{width:3,height:3},hut:{width:3,depth:3,height:3},pillar:{height:3},pyramid:{width:3,depth:3,height:2}}[shape];
 const params={shape,origin,size,block},out=expandBuild(params,{creative:true});
 assert.deepEqual(out,expandBuild({...params,source:null},{creative:true}));
 assert.deepEqual([...out].sort((a,b)=>key(a).localeCompare(key(b))),expandBuild({...params,source}).sort((a,b)=>key(a).localeCompare(key(b))));
});

test('trusted context has optional strict boolean creative and rejects job-controlled escalation',()=>{
 const c=context(),{creative,...legacy}=c;
 assert.ok(validBuildContext(legacy));assert.ok(validBuildContext(c));assert.ok(validBuildContext({...c,creative:false}));
 for(const creative of [undefined,null,1,'true',{},[]])assert.equal(validBuildContext({...c,creative}),false);
 for(const c of [null,legacy,{...legacy,creative:false},{...legacy,creative:'true'}]) {
  const r=rig(undefined,{context:c});assert.equal(r.memory.job,null);assert.deepEqual(r.queue,[]);
 }
 const r=rig({source,placements:cells,creative:true});assert.equal(r.memory.job,null);assert.deepEqual(r.queue,[]);
});

for(const moves of ['fly','walk'])for(const sourceMode of ['absent','null','present'])test(`creative ${moves}, source=${sourceMode}: mixed palette completes empty-handed without chest actions`,()=>{
 const r=rig({placements:cells,...(sourceMode==='present'?{source}:sourceMode==='null'?{source:null}:{})},{context:context(moves)});r.pump();
 assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.placed,cells.length);assert.equal(r.memory.job.held,null);
 assert.deepEqual(r.memory.job.source,sourceMode==='present'?source:null);
 assert.deepEqual(r.world,new Map(cells.map(p=>[key(p),p.block])));
 assert.equal(r.sent.filter(a=>a.kind==='mc.place').length,cells.length);
 if(moves==='walk')assert.ok(r.sent.filter(a=>a.kind==='mc.goto').every(a=>a.payload.y===78));
 let replay=initialMemory(body);for(const row of r.trace){const out=step(row.event,replay);assert.deepEqual(out,row.out);replay=out.memory;}
});

test('creative skips existing desired cells and never overwrites occupied cells',()=>{
 const done=rig(undefined,{world:cells.map(p=>[key(p),p.block])});done.pump();
 assert.equal(done.memory.job.status,'done');assert.equal(done.memory.job.skipped,3);assert.equal(done.memory.job.placed,0);
 const occupied=rig(undefined,{world:[[key(origin),'minecraft:gold_block']]});occupied.pump();
 assert.equal(occupied.memory.job.failure.code,'occupied_destination');assert.equal(occupied.memory.job.placed,0);
 assert.equal(occupied.world.get(key(origin)),'minecraft:gold_block');
});

test('creative retains supported-frontier checks and rejects impossible walking access',()=>{
 const unsupported=rig(undefined,{supports:[]});unsupported.pump();
 assert.equal(unsupported.memory.job.failure.code,'no_supported_frontier');assert.equal(unsupported.memory.job.placed,0);
 assert.equal(unsupported.sent.some(a=>a.kind==='mc.place'),false);
 const high={x:0,y:90,z:0,block},c={...context('walk'),reserved:[{x:0,y:90,z:0}]};
 const walker=rig({placements:[high]},{context:c});walker.pump();
 assert.equal(walker.memory.job.failure.code,'no_ground_access');assert.equal(walker.sent.some(a=>a.kind==='mc.place'),false);
});

test('creative traverses to a visible supported frontier instead of placing unsupported nearest cells',()=>{
 const placements=[0,1,2].map(x=>({x,y:81,z:0,block}));
 const c={...context(),reserved:placements.map(({x,y,z})=>({x,y,z}))};
 const r=rig({placements},{context:c,supports:[{pos:{x:2,y:80,z:0},block:other}]});r.pump();
 assert.equal(r.memory.job.status,'done');
 assert.deepEqual(r.sent.filter(a=>a.kind==='mc.place').map(a=>a.payload.x),[2,1,0]);
});

for(const flaw of ['held','missing-held','missing-change','duplicate-change','wrong-position','wrong-from','wrong-to','failed'])test(`creative rejects invalid place receipt: ${flaw}`,()=>{
 const r=rig(undefined,{result:(a,r)=>{
  if(a.kind!=='mc.place')return r;
  if(flaw==='held')r.evidence.held={item:block,count:1};
  if(flaw==='missing-held')delete r.evidence.held;
  if(flaw==='missing-change')delete r.evidence.changed;
  if(flaw==='duplicate-change')r.evidence.changed.push(clone(r.evidence.changed[0]));
  if(flaw==='wrong-position')r.evidence.changed[0].pos.x=5;
  if(flaw==='wrong-from')r.evidence.changed[0].from='minecraft:stone';
  if(flaw==='wrong-to')r.evidence.changed[0].to='minecraft:gold_block';
  if(flaw==='failed'){r.status='failed';r.code='interrupted';}
  return r;
 }});r.pump();assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.placed,0);
 assert.equal(r.sent.filter(a=>a.kind==='mc.place').length,1);assert.ok(r.sent.some(a=>a.kind==='mc.stop'));
});

test('creative keeps arrival and inventory receipt barriers',()=>{
 const arrival=rig(undefined,{result:(a,r)=>a.kind==='mc.goto'?{...r,evidence:{pos:{x:500,y:78,z:500}}}:r});arrival.pump();
 assert.equal(arrival.memory.job.failure.code,'invalid_arrival');assert.equal(arrival.memory.job.placed,0);
 for(const inventory of [[{item:block,count:0}],[{item:block,count:65}],[{item:block,count:2,extra:true}],
  [{item:block,count:2},{item:other,count:1}]]) {
  const hand=rig(undefined,{inventory});hand.pump();
  assert.equal(hand.memory.job.failure.code,'invalid_inventory');assert.equal(hand.memory.job.placed,0);
 }
});

for(const moves of ['fly','walk'])for(const sourceMode of ['absent','null','present'])
 for(const held of [{item:'minecraft:stone',count:46},{item:'minecraft:diamond',count:1}])
 test(`creative ${moves}, source=${sourceMode}: preserves preexisting ${held.item} through completion`,()=>{
 const inventory=[clone(held)],r=rig({placements:cells,...(sourceMode==='present'?{source}:sourceMode==='null'?{source:null}:{})},
  {context:context(moves),inventory});r.pump();
 assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.placed,cells.length);
 assert.deepEqual(r.memory.job.held,held);assert.deepEqual(inventory,[held]);
 assert.deepEqual(r.world,new Map(cells.map(p=>[key(p),p.block])));
 assert.equal(r.sent.filter(a=>a.kind==='mc.place').length,cells.length);
 assert.ok(r.sent.every(a=>!['mc.take','mc.store','mc.view_container','mc.stop'].includes(a.kind)));
 for(const row of r.trace.filter(row=>row.event.payload?.code==='placed')) {
  assert.deepEqual(row.event.payload.evidence.held,held);assert.deepEqual(row.out.memory.job.held,held);
 }
 let replay=initialMemory(body);for(const row of r.trace){const out=step(row.event,replay);assert.deepEqual(out,row.out);replay=out.memory;}
});

for(const changed of [null,{item:'minecraft:stone',count:45},{item:'minecraft:stone',count:47},
 {item:block,count:46},{item:'minecraft:stone',count:46,extra:true},undefined])
 test(`creative rejects changed or malformed preexisting hand: ${JSON.stringify(changed)}`,()=>{
 const held={item:'minecraft:stone',count:46},r=rig(undefined,{inventory:[held],result:(a,r)=>{
  if(a.kind==='mc.place'){if(changed===undefined)delete r.evidence.held;else r.evidence.held=clone(changed);}return r;
 }});r.pump();
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.failure.code,'invalid_place_evidence');
 assert.equal(r.memory.job.placed,0);assert.deepEqual(r.memory.job.held,held);
 assert.equal(r.sent.filter(a=>a.kind==='mc.place').length,1);assert.ok(r.sent.some(a=>a.kind==='mc.stop'));
});

test('creative with a preexisting hand skips all correct cells without unloading',()=>{
 const held={item:other,count:46},r=rig(undefined,{inventory:[held],world:cells.map(p=>[key(p),p.block])});r.pump();
 assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.skipped,cells.length);assert.equal(r.memory.job.placed,0);
 assert.deepEqual(r.memory.job.held,held);assert.equal(r.sent.some(a=>a.kind==='mc.store'),false);
});

test('survival still refuses a preexisting hand without moving or placing',()=>{
 const held={item:other,count:46},r=rig({source,placements:cells},{context:{...context(),creative:false},inventory:[held]});r.pump();
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.failure.code,'preexisting_held');
 assert.deepEqual(r.memory.job.held,held);assert.equal(r.memory.job.placed,0);
 assert.ok(r.sent.every(a=>!['mc.goto','mc.place','mc.take','mc.store'].includes(a.kind)));
});

test('creative source and placements remain claim/reservation fenced',()=>{
 for(const params of [{source:{...source,x:99},placements:cells},{placements:[{x:8,y:78,z:8,block}]},
  {placements:[{x:99,y:78,z:0,block}]}]) {
  const r=rig(params);assert.equal(r.memory.job,null);assert.deepEqual(r.queue,[]);
 }
});

test('active creative context is bound and stale/wrong-body receipts do not advance',()=>{
 const r=rig(),before=clone(r.memory),id=r.queue[0].correlation_id;
 r.feed({kind:'build.context',body,payload:{...context(),creative:false}});assert.deepEqual(r.memory,before);
 for(const e of [{body:'other',correlation_id:id},{body,correlation_id:'stale'}]) {
  r.feed({kind:'mc.result',...e,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});assert.deepEqual(r.memory,before);
 }
 r.pump();assert.equal(r.memory.job.status,'done');
});

test('creative recovery preserves freshly observed inventory without a null-source unload',()=>{
 const r=rig();
 // Supply recovery authorization before starting the job, exactly as a host does.
 let m=step({kind:'build.context',body,payload:{createdAtMs:10,claimRevision:'v1'}},r.initial).memory;
 m=step({kind:'job.start',body,payload:{id:'recover',kind:'build',params:{placements:cells}}},m).memory;
 m=step({kind:'transport.disconnected',body},m).memory;
 let out=step({kind:'body.appeared',body,payload:{session:'new',nowMs:20,maxAgeMs:100,claimRevision:'v1'}},m);
 out=step({kind:'mc.result',body,correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:'stopped'}},out.memory);
 assert.equal(out.actions[0].kind,'mc.query');
 out=step({kind:'mc.result',body,correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[{item:block,count:1}]}}},out.memory);
 assert.equal(out.memory.job.status,'running');assert.deepEqual(out.memory.job.held,{item:block,count:1});
 assert.equal(out.memory.job.reconcileInventory,undefined);assert.deepEqual(out.actions.map(a=>a.kind),['mc.goto']);
});
