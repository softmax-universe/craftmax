import '../../../minds/test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {CATALOG,TIERS,getEntry,selectEntries,caseSpec,referenceCapture,checkCatalogCapture,gradedLots} from '../catalog/index.mjs';
import {main as runMain,evaluate} from '../catalog/run.mjs';
import {checkCapture} from '../checks.mjs';
import {planRun} from '../run.mjs';
import {promptSet,validateCase} from '../prompts.mjs';
import {formMetrics,entrance,symmetry} from '../rules.mjs';
import {key,components,axes,neighbours} from '../scan.mjs';

const REQUIRED={
  1:['park-bench','street-lamp','well','campfire-seating','gazebo-mini','oak-tree-custom'],
  2:['stone-fountain','christmas-tree','stone-archway','windmill-tower','clock-tower','pixel-statue-creeper'],
  3:['starter-cottage','furnished-cabin','blacksmith-forge','greenhouse','boathouse-dock','watchtower'],
  4:['barn-and-silo','library-hall','two-story-villa','suspension-bridge','amphitheater','lighthouse'],
  5:['town-square','large-park','mountain-retreat-center','homestead-farmstead','harbor-market','connected-twin-houses']};
const dims=cells=>Object.fromEntries(axes.map(a=>[a,Math.max(...cells.map(c=>c[a]))-Math.min(...cells.map(c=>c[a]))+1]));

test('51 unique entries spanning all 5 tiers and the four size classes',()=>{
  assert.equal(CATALOG.length,51);
  assert.equal(new Set(CATALOG.map(e=>e.id)).size,51);
  assert.equal(new Set(CATALOG.map(e=>e.name)).size,51);
  assert.equal(new Set(CATALOG.map(e=>e.prompt)).size,51);
  for(const [tier,ids] of Object.entries(REQUIRED)){
    assert.deepEqual(CATALOG.filter(e=>e.tier===Number(tier)).map(e=>e.id).slice(0,6),ids,`tier ${tier}`);
    assert.ok(TIERS[tier]);
  }
  assert.deepEqual([...new Set(CATALOG.map(e=>e.sizeClass))].sort(),['composition','large','medium','small']);
  for(const id of ['town-square','large-park','mountain-retreat-center'])assert.equal(getEntry(id).sizeClass,'composition');
  assert.ok(Object.isFrozen(CATALOG));
});

test('every entry has valid metadata: prompt, bounds, materials and hard checks',()=>{
  for(const e of CATALOG){
    assert.match(e.id,/^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(e.name.trim());
    assert.ok(Number.isInteger(e.tier)&&e.tier>=1&&e.tier<=5);
    assert.ok(['small','medium','large','composition'].includes(e.sizeClass));
    assert.ok(e.prompt.length>=40&&e.prompt.length<=1024,`${e.id} prompt length`);
    assert.match(e.prompt,/^Build /);
    for(const a of axes){
      const lo=e.expectedBounds.min[a],hi=e.expectedBounds.max[a];
      assert.ok(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=1&&lo<=hi&&hi<=64,`${e.id} bounds ${a}`);
    }
    assert.ok(e.materials.length>=2&&e.materials.every(m=>/^minecraft:[a-z0-9_]+$/.test(m)),`${e.id} materials`);
    const h=e.hardChecks;
    assert.ok(h.minCells>=8&&h.minCells<h.maxCells&&h.maxCells<=4096);
    assert.ok(h.maxFill>0&&h.maxFill<=0.95&&h.minSilhouette>=0.02&&h.groundContact===true);
    assert.equal(typeof h.entrance,'boolean');
    assert.ok(h.symmetric===null||(['x','z'].includes(h.symmetric.axis)&&h.symmetric.threshold>0.5&&h.symmetric.threshold<=1));
    assert.ok(h.minMaterials>=2&&h.minMaterials<=e.materials.length);
    assert.doesNotThrow(()=>validateCase(caseSpec(e)),e.id);
  }
});

test('size classes grow monotonically with tier (small < medium < large < composition footprint)',()=>{
  const volume=e=>Object.values(e.expectedBounds.max).reduce((a,b)=>a*b,1);
  const avg=t=>CATALOG.filter(e=>e.tier===t).reduce((s,e)=>s+e.hardChecks.minCells,0)/CATALOG.filter(e=>e.tier===t).length;
  assert.ok(avg(1)<avg(2)&&avg(2)<avg(3)&&avg(3)<avg(4)&&avg(4)<avg(5));
  for(const e of CATALOG.filter(e=>e.tier===5))assert.ok(e.expectedBounds.max.x>=20&&e.expectedBounds.max.z>=8&&volume(e)>1500);
});

for(const entry of CATALOG)test(`reference blueprint passes deterministic checks: ${entry.id}`,()=>{
  const cells=entry.build(),h=entry.hardChecks,input=referenceCapture(entry),r=checkCatalogCapture(input,entry);
  assert.equal(r.pass,true,`${entry.id} ${JSON.stringify(r.checks)}`);
  assert.deepEqual(Object.values(r.checks).every(Boolean),true);
  assert.equal(new Set(cells.map(key)).size,cells.length,'no duplicate cells');
  assert.ok(cells.every(c=>Number.isInteger(c.x)&&Number.isInteger(c.y)&&Number.isInteger(c.z)&&c.y>=1&&c.x>=0&&c.z>=0));
  assert.deepEqual(entry.build(),cells,'deterministic');
  // bounds
  const d=dims(cells);
  for(const a of axes)assert.ok(d[a]>=entry.expectedBounds.min[a]&&d[a]<=entry.expectedBounds.max[a],`${entry.id} ${a}=${d[a]}`);
  // geometry: size, fill, silhouette deficit
  const m=formMetrics(cells);
  assert.ok(cells.length>=h.minCells&&cells.length<=h.maxCells,`${entry.id} cells=${cells.length}`);
  assert.ok(m.fillRatio<=h.maxFill,`${entry.id} fill=${m.fillRatio}`);
  assert.ok(m.silhouetteComplexity>=h.minSilhouette,`${entry.id} silhouette=${m.silhouetteComplexity}`);
  // grounding: every 6-connected part touches the support plane
  for(const part of components(cells))assert.ok(part.some(c=>c.y===1),`${entry.id} floating part`);
  assert.equal(r.checks.grounded,true);
  // entrance and symmetry follow the declared hard checks
  if(h.entrance)assert.equal(entrance(cells,0),true,`${entry.id} entrance`);
  if(h.symmetric)assert.ok(symmetry(cells,h.symmetric.axis)>=h.symmetric.threshold,`${entry.id} symmetry`);
  // material diversity: declared materials are exactly those used, and enough distinct ones
  const used=[...new Set(cells.map(c=>c.block))].sort();
  assert.deepEqual(used,[...entry.materials].sort());
  assert.ok(used.length>=h.minMaterials);
  assert.ok(used.every(b=>b!=='minecraft:air'));
});

test('hard checks have teeth: floating, hollowed, sealed and oversized variants are rejected',()=>{
  const entry=getEntry('starter-cottage'),base=referenceCapture(entry);
  const mutate=fn=>{const e={...entry,build:()=>fn(entry.build())};return checkCatalogCapture(referenceCapture(e),entry);};
  assert.equal(checkCatalogCapture(base,entry).pass,true);
  assert.equal(mutate(cells=>cells.map(x=>({...x,y:x.y+1}))).checks.grounded,false);
  assert.equal(mutate(cells=>[...cells,{x:3,y:1,z:5,block:'minecraft:oak_planks'},{x:3,y:2,z:5,block:'minecraft:oak_planks'}]).checks.structural,false);
  const sym=getEntry('stone-archway');
  assert.equal(checkCatalogCapture(referenceCapture({...sym,build:()=>sym.build().filter(x=>x.x!==8)}),sym).checks.structural,false);
  const tiny={...getEntry('well'),build:()=>getEntry('well').build().slice(0,5)};
  assert.equal(checkCatalogCapture(referenceCapture(tiny),getEntry('well')).checks.nontrivial,false);
});

// ---- compositions
const pathVoxels=cells=>cells.filter(c=>c.y===1&&['minecraft:gray_carpet','minecraft:light_gray_carpet'].includes(c.block));
const rectsOverlap=(a,b)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>0&&Math.min(a.z+a.d,b.z+b.d)-Math.max(a.z,b.z)>0;

for(const entry of CATALOG.filter(e=>e.tier===5))test(`composition is >=3 distinct named parts on disjoint footprints joined by paths/plaza: ${entry.id}`,()=>{
  const parts=entry.components,names=parts.map(p=>p.name);
  assert.ok(parts.length>=3);
  assert.equal(new Set(names).size,names.length,'distinct names');
  assert.ok(names.every(n=>/^[a-z0-9]+(-[a-z0-9]+)*$/.test(n)));
  assert.ok(parts.filter(p=>!p.scenery).length>=3,'at least 3 built sub-components (scenery excluded)');
  for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++)
    assert.equal(rectsOverlap(parts[i].footprint,parts[j].footprint),false,`${parts[i].name} overlaps ${parts[j].name}`);
  const route=pathVoxels(entry.build());
  assert.ok(route.length>1);
  assert.equal(components(route).length,1,'all path and plaza voxels must form one route');
  const routeAndEdges=route.flatMap(c=>[c,...neighbours(c).filter(n=>n.y===1)]);
  for(const {name,footprint:f} of parts.filter(p=>!p.scenery)) {
    assert.ok(routeAndEdges.some(c=>c.x>=f.x&&c.x<f.x+f.w&&c.z>=f.z&&c.z<f.z+f.d),
      `${entry.id}: route does not reach ${name}`);
  }
  // each component footprint contains voxels (nothing declared but not built)
  for(const p of parts){
    const f=p.footprint;let n=0;for(const c of entry.build())if(c.x>=f.x&&c.x<f.x+f.w&&c.z>=f.z&&c.z<f.z+f.d&&!/carpet$/.test(c.block))n++;
    assert.ok(n>=8,`${entry.id}/${p.name} empty`);
  }
});

test('named compositions in the brief expose the expected sub-components',()=>{
  const names=id=>getEntry(id).components.map(p=>p.name);
  assert.ok(['clock-tower','fountain','cottage','forge'].every(n=>names('town-square').includes(n)));
  assert.ok(['gazebo','pond'].every(n=>names('large-park').includes(n)));
  assert.ok(['main-lodge','mountain-backdrop'].every(n=>names('mountain-retreat-center').includes(n)));
  assert.deepEqual(names('connected-twin-houses').filter(n=>n.startsWith('house')).length,2);
});

// ---- selection / harness
test('selectEntries supports --case and --tier and rejects unknown input',()=>{
  assert.deepEqual(selectEntries({case:'lighthouse'}).map(e=>e.id),['lighthouse']);
  assert.deepEqual(selectEntries({tier:'5'}).map(e=>e.id).slice(0,6),REQUIRED[5]);
  assert.deepEqual(selectEntries({tier:1}).map(e=>e.id),REQUIRED[1]);
  assert.equal(selectEntries().length,51);
  for(const bad of [0,6,'x',1.5])assert.throws(()=>selectEntries({tier:bad}),/tier/);
  assert.throws(()=>selectEntries({case:'nope'}),/unknown/);
});

test('registered grading metadata cannot be changed by callers',()=>{
  const well=getEntry('well');
  assert.throws(()=>{well.hardChecks.minMaterials=1;},TypeError);
  assert.throws(()=>{well.expectedBounds.min.x=0;},TypeError);
  assert.throws(()=>{getEntry('town-square').components[0].footprint.x=99;},TypeError);
  assert.throws(()=>{well.materials.push('minecraft:stone');},TypeError);
});

test('offline CLI rejects conflicting, duplicate, unknown and incomplete selectors',()=>{
  for(const args of [[],['--case'],['--tier'],['--all','--case'],['--case','lighthouse','--tier','5'],
    ['--case','well','--case','well'],['--all','--list'],['--unknown'],['--tier','6']])
    assert.equal(runMain(args,()=>{}),2,JSON.stringify(args));
});

test('runner CLI lists, selects and evaluates offline',()=>{
  const lines=[];
  assert.equal(runMain(['--list'],l=>lines.push(l)),0);assert.equal(lines.length,51);
  const out=[];
  assert.equal(runMain(['--tier','2','--json'],l=>out.push(l)),0);
  const parsed=JSON.parse(out[0]);assert.equal(parsed.length,15);assert.ok(parsed.every(r=>r.pass&&r.tier===2));
  assert.equal(runMain(['--case','town-square'],l=>out.push(l)),0);assert.match(out.at(-1),/^PASS town-square tier=5/);
  assert.equal(runMain([],()=>{}),2);
  assert.equal(evaluate(getEntry('well')).pass,true);
});


test('catalog predicates supplement the generic checks on the scanned build',()=>{
  const entry=getEntry('well'),capture=referenceCapture(entry);
  const original=checkCatalogCapture(capture,entry);
  const {dimensions,fillRatio,silhouetteComplexity}=original.metrics;
  const cases=[
    ['minBounds',{expectedBounds:{...entry.expectedBounds,min:{...dimensions,x:dimensions.x+1}}}],
    ['minCells',{hardChecks:{...entry.hardChecks,minCells:original.cells.length+1}}],
    ['maxFill',{hardChecks:{...entry.hardChecks,maxFill:fillRatio-0.01}}],
    ['minSilhouette',{hardChecks:{...entry.hardChecks,minSilhouette:silhouetteComplexity+0.01}}]
  ];
  for(const [check,meta] of cases){
    const changed={...entry,...meta};
    assert.equal(checkCapture(capture,caseSpec(changed)).pass,true);
    const scored=checkCatalogCapture(capture,changed);
    assert.deepEqual(Object.keys(scored.checks).filter(k=>!scored.checks[k]),[check]);
    assert.equal(scored.pass,false);
  }
  const monochrome=referenceCapture({...entry,build:()=>entry.build().map(c=>({...c,block:'minecraft:stone'}))});
  assert.equal(checkCapture(monochrome,caseSpec(entry)).pass,true);
  assert.equal(checkCatalogCapture(monochrome,entry).checks.minMaterials,false);
});

test('farmstead accepts an alternate palette and route, and rejects a missing path voxel',()=>{
  const entry=getEntry('homestead-farmstead');
  const alternate=entry.build().map(c=>({...c,block:c.block==='minecraft:gray_carpet'?'minecraft:dirt_path':c.block}));
  const split=alternate.filter(c=>key(c)!=='7,1,4');
  const detour=[...split,...[3,4].map(z=>({x:8,y:1,z,block:'minecraft:dirt_path'}))];
  const alternateCapture=referenceCapture({...entry,build:()=>detour});
  assert.equal(checkCatalogCapture(alternateCapture,entry).pass,true);
  const broken=referenceCapture({...entry,build:()=>split});
  assert.equal(checkCapture(broken,caseSpec(entry)).pass,true);
  assert.equal(checkCatalogCapture(broken,entry).checks.connectedRoute,false);
  assert.equal(checkCatalogCapture(broken,entry).pass,false);
  const isolated=entry.build().filter(c=>!['minecraft:gray_carpet','minecraft:light_gray_carpet'].includes(c.block));
  isolated.push({x:0,y:1,z:7,block:'minecraft:dirt_path'},{x:1,y:1,z:7,block:'minecraft:dirt_path'});
  const isolatedCapture=referenceCapture({...entry,build:()=>isolated});
  assert.equal(checkCapture(isolatedCapture,caseSpec(entry)).pass,true);
  assert.equal(checkCatalogCapture(isolatedCapture,entry).checks.connectedRoute,false);
});

test('composition instructions disclose all graded lot offsets and route materials',()=>{
  for(const e of CATALOG.filter(e=>e.tier===5)){
    const request=caseSpec(e).request;
    for(const p of gradedLots(e)){
      const f=p.footprint;
      assert.ok(request.includes(`${p.name}=(${f.x},${f.z},${f.w},${f.d})`));
    }
    assert.ok(request.includes('gray_carpet'));
    assert.ok((request+' Origin x,y,z=(-29999984,319,-29999984).').length<=256,e.id);
  }
});

test('composition route must reach lots by faces, not diagonal corners',()=>{
  const entry=getEntry('connected-twin-houses');
  const cells=entry.build().filter(c=>!['minecraft:gray_carpet','minecraft:light_gray_carpet'].includes(c.block));
  for(let x=7;x<=15;x++)cells.push({x,y:1,z:6,block:'minecraft:dirt_path'});
  assert.equal(checkCatalogCapture(referenceCapture({...entry,build:()=>cells}),entry).checks.connectedRoute,false);
});

test('live harness plans catalog inventory from caseSpec while retaining the default promptSet',()=>{
  const single=planRun(['--plan','--case','lighthouse']);
  assert.deepEqual(single.cases,[caseSpec(getEntry('lighthouse'))]);
  assert.deepEqual(single.scheduled,[{id:'lighthouse',caseId:'lighthouse'}]);
  const tier=planRun(['--live','--config','unused.mjs','--tier','5']);
  assert.deepEqual(tier.cases,selectEntries({tier:5}).map(caseSpec));
  assert.deepEqual(tier.scheduled.map(s=>s.caseId),selectEntries({tier:5}).map(e=>e.id));
  assert.deepEqual(planRun(['--plan']).cases,promptSet.cases);
  for(const args of [['--case','missing'],['--tier','7'],['--case','well','--tier','1']]){
    assert.throws(()=>planRun(['--plan',...args]));
  }
});
test('conservatory preserves a two-block doorway through its stone perimeter',()=>{
  const occupied=new Set(getEntry('glass-conservatory').build().map(key));
  for(const y of [1,2])assert.equal(occupied.has(`6,${y},8`),false);
  for(const x of [5,7])assert.equal(occupied.has(`${x},1,8`),true,'door jamb retained');
});

test('watchtower spiral connects to the rooftop with two-block headroom',()=>{
  const cells=getEntry('spiral-watchtower').build(),occupied=new Set(cells.map(key));
  const spiral=[[2,1],[3,1],[4,1],[5,1],[5,2],[5,3],[5,4],[5,5],
    [4,5],[3,5],[2,5],[1,5],[1,4],[1,3],[1,2],[1,1]];
  const steps=spiral.map(([x,z],i)=>({x,y:1+Math.floor(i*11/16),z}));
  steps.push({x:2,y:12,z:1},{x:3,y:12,z:1});
  for(const [i,p] of steps.entries()){
    assert.ok(occupied.has(key(p)),`step ${i} has support`);
    for(const dy of [1,2])assert.equal(occupied.has(key({...p,y:p.y+dy})),false,`step ${i} headroom`);
    if(i){
      const prev=steps[i-1];
      assert.equal(Math.abs(p.x-prev.x)+Math.abs(p.z-prev.z),1,'face-adjacent step');
      assert.ok(p.y>=prev.y&&p.y-prev.y<=1,'at most one-block ascent');
    }
  }
  assert.equal(cells.find(c=>key(c)==='3,12,1').block,'minecraft:stone_bricks','route reaches roof deck');
});

test('expanded catalog retains all 21 requested builds and their defining details',()=>{
  const required=['unicorn-sculpture','lantern-gazebo','stone-arch-bridge','medieval-windmill',
    'striped-market-stall','tent-campsite','koi-pond','wishing-well','pixel-cat','garden-pergola',
    'two-story-tavern','glass-conservatory','spiral-watchtower','red-barn-pen','reading-library',
    'station-platform','beacon-lighthouse','oak-treehouse','lakeside-village','cliffside-lookout','castle-keep'];
  assert.equal(required.length,21);
  for(const id of required) assert.ok(getEntry(id).build().length>=50,id);
  const unicorn=getEntry('unicorn-sculpture').build();
  for(const [x,y,z,material] of [[6,7,0,'cyan_concrete'],[6,7,2,'cyan_concrete'],[5,6,1,'purple_concrete'],[6,9,1,'gold_block']])
    assert.equal(unicorn.find(c=>c.x===x&&c.y===y&&c.z===z)?.block,`minecraft:${material}`);
  assert.equal(new Set(unicorn.map(key)).size,unicorn.length,'accent replacement leaves no occupied-block duplicates');
  const panes=getEntry('glass-conservatory').build().filter(c=>c.block==='minecraft:glass_pane');
  assert.ok(panes.length>50);
  assert.ok(panes.every(c=>neighbours(c).some(n=>panes.some(p=>key(p)===key(n)))),'panes have connected neighbours');
  const bridge=getEntry('cliffside-lookout').build();
  for(let x=7;x<16;x++)assert.ok(bridge.some(c=>c.x===x&&c.y===6&&c.z===3),'continuous elevated skybridge');
  const village=getEntry('lakeside-village').components.map(c=>c.name);
  for(const name of ['bakery','smithy','florist','fountain','lamp-west','lamp-east','lake'])assert.ok(village.includes(name));
});
