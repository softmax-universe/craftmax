import test from 'node:test';
import assert from 'node:assert/strict';
import {expandBuild,cellKey} from '../core/build-shapes.js';
import {validateSupport,simulateOrder,billOfMaterials,verifyBuild,preflightBuild,checkPreflight,supported} from '../core/build-plan.js';
import {snapshotsFor} from '../test-support/build-plan.js';
import {createArtifact} from '../design/index.js';
const source={x:-6,y:78,z:0},origin={x:0,y:78,z:0},block='minecraft:oak_planks';
const hut=expandBuild({source,shape:'hut',origin,size:{width:3,depth:3,height:3},block});
const params=cells=>({source,placements:cells});
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
test('grounded hut roof, detached raised roof (every cell), grounded L overhang',()=>{
 const s=snapshotsFor(hut);assert.deepEqual(validateSupport(hut,s.survey).floating,[]);
 assert.equal(preflightBuild(params(hut),s).status,'supported');
 const raised=hut.map(p=>({...p,y:p.y===80?81:p.y})),r=snapshotsFor(raised);
 assert.deepEqual(validateSupport(raised,r.survey).floating.map(cellKey).sort(),raised.filter(p=>p.y===81).map(cellKey).sort());
 const l=[{...origin,block},{...origin,y:79,block},{...origin,x:1,y:79,block},{...origin,x:2,y:79,block}];
 assert.deepEqual(validateSupport(l,snapshotsFor(l).survey).floating,[]);
 assert.equal(simulateOrder(l,snapshotsFor(l).survey).reachability,'unavailable');
});
test('unknown/stale/malformed survey never proves support or unsupported design',()=>{
 const cells=[{...origin,block}],s=snapshotsFor(cells,{ground:false});
 for(const survey of [undefined,{...s.survey,fresh:false},{...s.survey,cells:[]},
  {...s.survey,cells:[...s.survey.cells,s.survey.cells[0]]},
  {...s.survey,cells:s.survey.cells.map(p=>p.y===77?{...p,block:'minecraft:unknown_block'}:p)}]) {
  const result=validateSupport(cells,survey);assert.equal(result.complete,false);assert.deepEqual(result.floating,[]);
  assert.equal(preflightBuild(params(cells),{...s,survey}).status,'draft');
 }
});
test('complete binding rejects changed geometry/source/design/origin and every freshness/revision mismatch',()=>{
 const p=params(hut),s=snapshotsFor(hut),report=preflightBuild(p,s);
 assert.equal(report.complete,true);assert.equal(report.executionAuthority,false);
 assert.deepEqual(checkPreflight(p,report,s),{code:null});
 const variants=[];
 for(const k of ['survey','claim','stock'])for(const update of [{fresh:false},{revision:'other'},{revision:null}])variants.push({...s,[k]:{...s[k],...update}});
 variants.push({...s,design:{...s.design,revision:'other'}},{...s,design:{...s.design,origin:{...origin,x:1}}});
 for(const current of variants)assert.equal(checkPreflight(p,report,current).code,'preflight_mismatch');
 for(const changed of [{...p,source:{...source,x:-5}},params(hut.map((c,i)=>i?c:{...c,block:'minecraft:stone'}))])assert.equal(checkPreflight(changed,report,s).code,'preflight_mismatch');
 assert.equal(checkPreflight(p,{...report,status:'unsupported'},s).code,'preflight_mismatch');
 assert.equal(preflightBuild(p,{...s,design:undefined}).status,'draft');
});
test('1..4096 bounds, duplicate cells, palette and coordinates; deterministic immutable reducers',()=>{
 for(const cells of [[],Array.from({length:4097},(_,x)=>({x,y:78,z:0,block})),[{...origin,block},{...origin,block}],
  [{...origin,y:2046,block}],[{...origin,x:29999969,block}],[{...origin,block:'minecraft:oak_door'}]])assert.throws(()=>simulateOrder(cells));
 const cells=Array.from({length:4096},(_,i)=>({x:i%64,y:78,z:Math.floor(i/64),block})),s=snapshotsFor(cells);
 const p=freeze(params(cells));freeze(s);
 const a=preflightBuild(p,s),b=preflightBuild(p,s);assert.deepEqual(a,b);assert.equal(a.complete,true);assert.equal(a.order.length,4096);
});
test('BOM separates desired/correct/stock/shortage; missing or stale stock remains unknown, no dig credit',()=>{
 const cells=[0,1,2].map(x=>({...origin,x,block})),s=snapshotsFor(cells);
 s.survey.cells.find(p=>cellKey(p)===cellKey(cells[0])).block=block;
 s.stock.items=[{item:block,count:1}];
 assert.deepEqual(billOfMaterials(cells,s.survey,s.stock),{needs:{[block]:3},alreadyCorrect:{[block]:1},remaining:{[block]:2},fromStock:{[block]:1},missing:{[block]:1},stockKnown:true,unknownCells:0});
 for(const stock of [undefined,{...s.stock,fresh:false},{...s.stock,items:[{item:block,count:-1}]}]) {
  const b=billOfMaterials(cells,s.survey,stock);assert.equal(b.stockKnown,false);assert.equal(b.fromStock[block],null);assert.equal(b.missing[block],null);
 }
 const unknown=billOfMaterials(cells,undefined,s.stock);assert.equal(unknown.unknownCells,3);assert.deepEqual(unknown.alreadyCorrect,{});
 assert.deepEqual(createArtifact(cells).materials,billOfMaterials(cells).needs);
 // CB-1 retains unsupported draft palette names; conversion still validates them.
 assert.deepEqual(createArtifact([{...origin,block:'minecraft:oak_door'}]).materials,{'minecraft:oak_door':1});
});
test('BOM accepts mixed chest item types without treating non-build items as materials',()=>{
 const cells=[{...origin,block}],s=snapshotsFor(cells);
 s.stock.items=[{item:block,count:1},{item:'minecraft:torch',count:12},{item:'minecraft:diamond_pickaxe',count:1}];
 const bill=billOfMaterials(cells,s.survey,s.stock);
 assert.equal(bill.stockKnown,true);assert.deepEqual(bill.fromStock,{[block]:1});assert.deepEqual(bill.missing,{[block]:0});
 assert.equal(preflightBuild(params(cells),s).complete,true);
 for(const item of ['torch','minecraft:bad item',''])assert.equal(billOfMaterials(cells,s.survey,{...s.stock,items:[{item,count:1}]}).stockKnown,false);
});
test('cave/void air destinations match executor occupancy, not supported placement',()=>{
 const cells=[{...origin,block}];
 for(const air of ['minecraft:cave_air','minecraft:void_air']) {
  const s=snapshotsFor(cells);s.survey.cells.find(p=>cellKey(p)===cellKey(origin)).block=air;
  const plan=preflightBuild(params(cells),s);
  assert.equal(plan.complete,true);assert.equal(plan.status,'conflict');
  assert.deepEqual(plan.order,[]);assert.deepEqual(plan.conflicts,cells);
 }
});
test('mixed-material order is explicitly geometric, never an executor schedule',()=>{
 const cells=[0,1,2].map(x=>({...origin,x,block:x===1?'minecraft:stone':block}));
 const plan=preflightBuild(params(cells),snapshotsFor(cells));
 assert.equal(plan.orderKind,'geometric-support');assert.equal(plan.reachability,'unavailable');
 assert.equal(plan.executionAuthority,false);assert.deepEqual(plan.order.map(p=>p.x),[0,1,2]);
});
test('verification distinguishes total/correct/missing/wrong/unknown and stale evidence',()=>{
 const cells=[0,1,2,3].map(x=>({...origin,x,block}));
 const survey={fresh:true,revision:'s',cells:[cells[0],{...cells[1],block:'minecraft:air'},{...cells[2],block:'minecraft:stone'}]};
 assert.deepEqual(verifyBuild(cells,survey),{total:4,correct:1,missing:1,wrong:1,unknown:1,pct:25});
 assert.deepEqual(verifyBuild(cells,{...survey,fresh:false}),{total:4,correct:0,missing:0,wrong:0,unknown:4,pct:0});
});
test('seeded simulation frontier equals conservative executor support predicate at every step',()=>{
 let seed=127;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let n=0;n<64;n++) {
  const cells=Array.from({length:12},(_,i)=>({x:i%4,y:78+Math.floor(i/4),z:0,block}));
  const s=snapshotsFor(cells,{ground:false});
  for(const p of s.survey.cells)if(p.y===77&&random()<0.5)p.block=random()<0.5?'minecraft:obsidian':'minecraft:water';
  const out=simulateOrder(cells,s.survey,source),blocks=s.survey.cells.map(p=>({pos:{x:p.x,y:p.y,z:p.z},block:p.block}));
  for(const p of out.order) {assert.ok(supported(p,blocks));blocks.push({pos:p,block:p.block});}
  for(const p of out.unsupported)assert.equal(supported(p,blocks),false);
 }
});
test('malformed snapshot block identifiers stay unknown in every reducer',()=>{
 const cells=[{...origin,block}],s=snapshotsFor(cells);
 for(const bad of ['',null,'stone','minecraft:bad block']) {
  const survey={...s.survey,cells:s.survey.cells.map(p=>cellKey(p)===cellKey(origin)?{...p,block:bad}:p)};
  const plan=preflightBuild(params(cells),{...s,survey});
  assert.equal(plan.status,'draft');assert.deepEqual(plan.conflicts,[]);
  assert.equal(plan.verification.unknown,1);assert.equal(plan.verification.wrong,0);
  assert.equal(plan.bill.unknownCells,1);
 }
});

