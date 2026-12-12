import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,expandBuild} from '../core/index.js';
import {preflightBuild,simulateOrder} from '../core/build-plan.js';
import {snapshotsFor} from '../test-support/build-plan.js';
const source={x:-6,y:78,z:0},origin={x:0,y:78,z:0},block='minecraft:oak_planks';
const clone=v=>JSON.parse(JSON.stringify(v));
const key=p=>`${p.x},${p.y},${p.z}`;
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
function rig(params={source,shape:'floor',origin,size:{width:3,depth:3},block}, options={}) {
 let memory=initialMemory('pip'),held=options.held??null,stock=options.stock??4096,world=new Map(options.world??[]),queue=[],trace=[],replies=[];
 const supports=options.supports??Array.from({length:49},(_,i)=>[`${i%7-1},77,${Math.floor(i/7)-1}`,'minecraft:stone']);
 const feed=e=>{if(options.compact)memory.history=[];const before=clone(memory),one=step(freeze(clone(e)),freeze(clone(memory))),two=step(clone(e),clone(memory));assert.deepEqual(one,two);assert.deepEqual(memory,before);memory=one.memory;queue.push(...one.actions);trace.push({event:e,output:clone(one)});};
 feed({kind:'job.start',body:'pip',payload:{id:'build',kind:'build',params,...(options.preflight?{preflight:options.preflight}:{})}});
 const pump=(hook=()=>{})=>{for(let n=0;queue.length;n++){
   assert.ok(n<10000);const a=queue.shift();hook(a);let evidence={},code,status='done';
   if(a.kind==='mc.reply'){replies.push(a.payload.text);continue;}
   if(a.kind==='mc.query'){code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:held?[held]:[]}:{what:'nearest_blocks',blocks:[...world,...supports].map(([k,b])=>{const[x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block:b};})};}
   else if(a.kind==='mc.goto'){assert.equal(a.payload.r,1,'wire radius is an integer >=1');code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
   else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:stock?[{slot:0,item:block,count:Math.min(64,stock)}]:[]};}
   else if(a.kind==='mc.take'){if(!stock){status='failed';code='no_item';}else{code='taken';const count=Math.min(a.payload.count,stock);stock-=count;held={item:a.payload.item,count};evidence={item:held.item,count,held:clone(held)};}}
   else if(a.kind==='mc.place'){code='placed';assert.ok([...world,...supports].some(([k])=>{const[x,y,z]=k.split(',').map(Number);return Math.abs(x-a.payload.x)+Math.abs(y-a.payload.y)+Math.abs(z-a.payload.z)===1;}),'placement needs support');assert.ok(!world.has(key(a.payload)),'must not overwrite');world.set(key(a.payload),a.payload.block);held.count--;if(!held.count)held=null;evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:a.payload.block}],held:clone(held)};}
   else if(a.kind==='mc.store'){code='stored';stock+=held.count;evidence={item:held.item,count:held.count,held:null};held=null;}
   else if(a.kind==='mc.stop')code='stopped';else assert.fail(a.kind);
   feed({kind:'mc.result',body:'pip',correlation_id:a.correlation_id,payload:{status,code,evidence}});
 }};
 return {feed,pump,get memory(){return memory;},get queue(){return queue;},world,replies,trace,setStock:n=>{stock=n;},setHeld:v=>{held=v;},supports};
}
for(const shape of ['floor','wall','hut','pillar']) for(const n of [3,4,5]) test(`named ${shape} ${n}: exact independent geometry and repeat skips`,()=>{
 const size=shape==='floor'?{width:n,depth:n}:shape==='wall'?{width:n,height:n}:shape==='hut'?{width:n,depth:n,height:n}:{height:n};
 const params={source,shape,origin,size,block},r=rig(params);r.pump();assert.equal(r.memory.job.status,'done');
 const expected=new Map();for(let y=0;y<(size.height??1);y++)for(let x=0;x<(size.width??1);x++)for(let z=0;z<(size.depth??1);z++){
  if(shape==='hut'&&x>0&&x<n-1&&y>0&&y<n-1&&z>0&&z<n-1)continue;expected.set(`${x},${78+y},${z}`,block);
 }
 assert.deepEqual(r.world,expected);assert.equal(r.memory.job.placed,expected.size);
 const repeated=rig(params,{world:[...r.world]});repeated.pump();assert.equal(repeated.memory.job.placed,0);assert.equal(repeated.memory.job.skipped,expected.size);
 let replay=initialMemory('pip');for(const row of r.trace){const out=step(row.event,replay);assert.deepEqual(out,row.output);replay=out.memory;}
});
test('missing stock: one counted reply, ticks cannot steal job, fresh stock resumes without instruction',()=>{
 const r=rig(undefined,{stock:2});r.pump();assert.equal(r.memory.job.status,'waiting-material');assert.match(r.replies[0],/7 minecraft:oak_planks/);
 for(let i=0;i<3;i++){r.feed({kind:'job.tick',body:'pip'});r.pump();}
 assert.equal(r.replies.length,1);
 for(const kind of ['haul','move-block','build']){r.feed({kind:'job.start',body:'pip',payload:{id:'replacement',kind,params:{}}});r.pump();assert.equal(r.memory.job.id,'build');}
 r.setStock(7);r.feed({kind:'job.tick',body:'pip'});r.pump();assert.equal(r.memory.job.status,'done');assert.equal(r.world.size,9);assert.equal(r.replies.filter(s=>s.includes('Build needs')).length,1);
});
const mineContext={claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:0,y:79,z:0}};
const mineStart={kind:'job.start',body:'pip',payload:{id:'next-mine',kind:'mine',params:{box:{min:origin,max:origin},drops_to:{x:5,y:78,z:0}}}};
test('completed build permits fresh mining context and a new mine through public step',()=>{
 const r=rig();r.pump();assert.equal(r.memory.job.status,'done');
 r.feed({kind:'mine.context',body:'pip',payload:mineContext});assert.deepEqual(r.memory.mineContext,mineContext);
 r.feed(mineStart);assert.equal(r.memory.job.kind,'mine');assert.equal(r.memory.job.status,'running');assert.equal(r.queue[0].kind,'mc.query');
});
test('completed build permits trusted mining context refresh, not wrong-body or malformed replacement',()=>{
 const r=rig();r.pump();
 r.feed({kind:'mine.context',body:'pip',payload:mineContext});
 const next={...mineContext,pos:{x:1,y:79,z:0}};
 r.feed({kind:'mine.context',body:'pip',payload:next});assert.deepEqual(r.memory.mineContext,next);
 for(const e of [{kind:'mine.context',body:'other',payload:mineContext},{kind:'mine.context',body:'pip',payload:{claim:{}}}]){r.feed(e);assert.deepEqual(r.memory.mineContext,next);}
 r.feed(mineStart);assert.equal(r.memory.job.kind,'mine');assert.deepEqual(r.memory.job.pos,next.pos);
});
for(const waiting of [false,true])test(`mining context cannot replace ${waiting?'material-waiting':'active'} build ownership`,()=>{
 const r=rig(undefined,{stock:0});if(waiting)r.pump();
 const before=clone(r.memory);r.feed({kind:'mine.context',body:'pip',payload:mineContext});assert.deepEqual(r.memory,before);
 r.feed(mineStart);assert.deepEqual(r.memory,before);
});
test('source disappears after view: stop fence before read/restock retry',()=>{
 const r=rig();let removed=false;r.pump(a=>{if(a.kind==='mc.take'&&!removed){removed=true;r.setStock(0);}});
 assert.equal(r.memory.job.status,'waiting-material');assert.equal(r.memory.stop,null);assert.equal(r.memory.job.placed,0);
 r.setStock(9);r.feed({kind:'job.tick',body:'pip'});r.pump();assert.equal(r.memory.job.status,'done');
});
test('occupied target is preserved, stale/wrong body results never advance',()=>{
 const r=rig(undefined,{world:[['0,78,0','minecraft:gold_block']]});const m=clone(r.memory),id=r.queue[0].correlation_id;
 r.feed({kind:'mc.result',body:'other',correlation_id:id,payload:{status:'done',code:'queried',evidence:{inventory:[]}}});assert.deepEqual(r.memory,m);
 r.feed({kind:'mc.result',body:'pip',correlation_id:'stale',payload:{}});assert.deepEqual(r.memory,m);
 r.pump();assert.equal(r.memory.job.status,'needs-help');assert.equal(r.world.get('0,78,0'),'minecraft:gold_block');
});
test('failed stop is retained across ticks and new instructions',()=>{
 let m=initialMemory('pip');const params={source,shape:'pillar',origin,size:{height:3},block};
 let out=step({kind:'job.start',body:'pip',payload:{id:'a',kind:'build',params}},m);m=out.memory;
 out=step({kind:'mc.result',body:'pip',correlation_id:out.actions[0].correlation_id,payload:{status:'failed',code:'killed'}},m);m=out.memory;
 const stop=m.stop;out=step({kind:'mc.result',body:'pip',correlation_id:stop.action.correlation_id,payload:{status:'failed',code:'killed'}},m);m=out.memory;
 for(const e of [{kind:'job.tick',body:'pip'},{kind:'job.start',body:'pip',payload:{id:'b',kind:'build',params}}]){out=step(e,m);assert.deepEqual(out.actions,[]);assert.deepEqual(out.memory.stop,stop);}
});
test('strict shape and block-list validation, bounded coordinates, duplicate and oriented blocks rejected',()=>{
 const valid={source,placements:[{...origin,block}]};assert.equal(expandBuild(valid).length,1);
 for(const params of [{...valid,placements:[]},{...valid,placements:[...valid.placements,...valid.placements]},{...valid,placements:[{...origin,block:'minecraft:oak_door'}]},{...valid,placements:[{...origin,x:Infinity,block}]},{source,shape:'hut',origin,size:{width:2,depth:3,height:3},block},{source,shape:'floor',origin,size:{width:33,depth:3},block}])assert.throws(()=>expandBuild(params));
});

test('valid receipts progress after diagnostic history is compacted before every step',()=>{
 const r=rig(undefined,{compact:true});r.pump();assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.placed,9);
});
test('constructible block-list bridge begins at the supported far end, not the nearest cell',()=>{
 const placements=[0,1,2].map(x=>({x,y:81,z:0,block}));
 const r=rig({source,placements},{stock:3,supports:[['2,80,0','minecraft:stone']]});r.pump();
 assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.placed,3);
 const placed=r.trace.flatMap(row=>row.output.actions).filter(a=>a.kind==='mc.place').map(a=>a.payload.x);
 assert.deepEqual(placed,[2,1,0]);
});
for(const failure of ['hand','non-palette-hand','destination','support']) test(`owner intervention permits a fresh build after ${failure} precondition`,()=>{
 const params={source,placements:[{...origin,block}]};
 const r=rig(params, failure==='hand'?{held:{item:block,count:1}}:failure==='non-palette-hand'?{held:{item:'minecraft:apple',count:1}}:failure==='destination'?{world:[[key(origin),'minecraft:gold_block']]}:{supports:[]});
 r.pump();assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.stop,null);
 assert.deepEqual(r.memory.banned,[],'successful observations are not failed actions');
 r.setHeld(null);r.world.clear();if(failure==='support')r.supports.push(['0,77,0','minecraft:stone']);
 r.feed({kind:'job.start',body:'pip',payload:{id:'after-owner-help',kind:'build',params}});r.pump();
 assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.placed,1);
});
for(const support of ['bedrock','sandstone','obsidian']) test(`non-placement terrain supports: ${support}`,()=>{
 const r=rig({source,placements:[{...origin,block}]},{supports:[['0,77,0',`minecraft:${support}`]]});r.pump();
 assert.equal(r.memory.job.status,'done');assert.equal(r.memory.job.placed,1);
});
for(const support of ['air','water','lava','short_grass','unknown_block']) test(`non-solid or unknown terrain is not support: ${support}`,()=>{
 const r=rig({source,placements:[{...origin,block}]},{supports:[['0,77,0',`minecraft:${support}`]]});r.pump();
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.placed,0);
});

test('complete matching unsupported preflight refuses before inventory/Stop/reply with bounded cells',()=>{
 const placements=Array.from({length:20},(_,x)=>({x,y:81,z:0,block})),params={source,placements};
 const current=snapshotsFor(placements),report=preflightBuild(params,current);
 assert.equal(report.status,'unsupported');
 const out=step({kind:'job.start',body:'pip',payload:{id:'unsupported',kind:'build',params,preflight:{report,current}}},initialMemory('pip'));
 assert.equal(out.code,'unsupported_design');assert.deepEqual(out.actions,[]);assert.equal(out.diagnostics.length,16);assert.equal(out.memory.job,null);
});
test('stale complete preflight rejects; draft or absent evidence preserves legacy admission',()=>{
 const params={source,placements:[{...origin,block}]},current=snapshotsFor(params.placements),report=preflightBuild(params,current);
 for(const changed of [{...current,claim:{...current.claim,revision:'revoked'}},{...current,stock:{...current.stock,fresh:false}},{...current,design:{...current.design,origin:{...origin,x:1}}}]) {
  const out=step({kind:'job.start',body:'pip',payload:{id:'mismatch',kind:'build',params,preflight:{report,current:changed}}},initialMemory('pip'));
  assert.equal(out.code,'preflight_mismatch');assert.deepEqual(out.actions,[]);
 }
 for(const preflight of [undefined,{report:preflightBuild(params,{}),current:{}}]) {
  const r=rig(params,{preflight});assert.equal(r.queue[0].kind,'mc.query');r.pump();assert.equal(r.memory.job.status,'done');
 }
});
test('matching supported preflight does not waive current support or runtime reach refusal',()=>{
 const params={source,placements:[{...origin,block}]},current=snapshotsFor(params.placements),report=preflightBuild(params,current);
 const r=rig(params,{preflight:{report,current},supports:[]});r.pump();assert.equal(r.memory.job.failure.code,'no_supported_frontier');
 let out=step({kind:'job.start',body:'pip',payload:{id:'reach',kind:'build',params,preflight:{report,current}}},initialMemory('pip'));
 out=step({kind:'mc.result',body:'pip',correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}},out.memory);
 out=step({kind:'mc.result',body:'pip',correlation_id:out.actions[0].correlation_id,payload:{status:'rejected',code:'out_of_reach'}},out.memory);
 assert.equal(out.memory.job.failure.code,'out_of_reach');assert.equal(out.memory.job.placed,0);assert.ok(out.actions.some(a=>a.kind==='mc.stop'));
});
test('seeded plans agree with actual executor placement/no-frontier outcomes',()=>{
 let seed=127;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let n=0;n<24;n++) {
  const placements=Array.from({length:8},(_,i)=>({x:i%4,y:78+Math.floor(i/4),z:0,block})),params={source,placements},current=snapshotsFor(placements,{ground:false});
  for(const p of current.survey.cells)if(p.y===77&&random()<0.3)p.block='minecraft:bedrock';
  const simulated=simulateOrder(placements,current.survey,source),supports=current.survey.cells.filter(p=>p.block!=='minecraft:air').map(p=>[key(p),p.block]);
  const r=rig(params,{supports});r.pump();assert.equal(r.memory.job.placed,simulated.order.length);
  assert.equal(r.memory.job.status,simulated.unsupported.length?'needs-help':'done');
 }
});

test('unsupported disconnected block list stops boundedly without placing or fetching',()=>{
 const placements=[0,1,2].map(x=>({x,y:81,z:0,block}));
 const r=rig({source,placements},{supports:[]});r.pump();
 assert.equal(r.memory.job.status,'needs-help');assert.equal(r.memory.job.placed,0);assert.equal(r.world.size,0);
 assert.ok(!r.trace.flatMap(row=>row.output.actions).some(a=>a.kind==='mc.take'));
});
