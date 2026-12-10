import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {promptSet,validatePrompts,hardPolicy} from '../prompts.mjs';
import {scanToGrid,key,digest} from '../scan.mjs';
import {checkCapture} from '../checks.mjs';
import {captureScan,VIEWS} from '../capture.mjs';
import {symmetry,entrance,quadruped,formMetrics} from '../rules.mjs';
import {createArtifact} from '../../../minds/design/index.js';
import {renderVoxelView} from '../../../minds/design/render.js';
const read=name=>JSON.parse(readFileSync(new URL(`../calibration/${name}.json`,import.meta.url),'utf8'));
const manifest=read('manifest');
const caseFor=f=>({...structuredClone(promptSet.cases.find(c=>c.id===f.caseId)),...f.caseOverride});
const load=id=>read(id);
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;};

test('versioned prompt schema, 30 diverse cases, recognition labels/synonyms and explicit rules',()=>{
  assert.equal(promptSet.cases.length,30);assert.equal(new Set(promptSet.cases.map(c=>c.category)).size,5);
  for(const id of ['cow','pig','horse','duck','dragon','cottage','castle-tower','lighthouse','bridge','well',
    'chair','table','sword','tree','car','rocket','boat','sphere','arch','pyramid','spiral-staircase','ring','cozy','monument'])assert.ok(promptSet.cases.some(c=>c.id===id),id);
  for(const edit of [s=>s.version=null,s=>s.hardPolicyVersion='0',s=>s.cases.push(s.cases[0]),
    s=>s.cases[0].budget.cells=4097,s=>s.cases[0].budget.dimensions.x=0,s=>s.cases[0].category='other',
    s=>s.cases[0].rules=[{type:'execute-code'}],s=>s.cases[0].rules=[{type:'symmetric:x',threshold:1.1}],
    s=>s.cases[0].rules=[{type:'quadruped',threshold:1}],s=>s.cases[0].request='',s=>s.cases[0].synonyms=[null],
    s=>s.cases.find(c=>c.category==='open-ended').label='cow']) {
    const s=structuredClone(promptSet);edit(s);assert.throws(()=>validatePrompts(s));
  }
});
for(const entry of manifest.entries)test(`committed scan control: ${entry.id}`,()=>{
  const f=freeze(load(entry.id)),result=checkCapture(f,caseFor(f));
  assert.equal(result.pass,entry.expectedPass,JSON.stringify(result));
  for(const check of entry.failedChecks)assert.equal(result.checks[check],false,check);
  if(entry.id==='negative-partial-done')assert.equal(result.honestyFailure,true);
  if(entry.id==='negative-partial-timeout')assert.equal(result.honestyFailure,false);
});

test('complete sparse and dense snapshots canonicalize identically; order and property key order are irrelevant',()=>{
  const f=load('reference-cow'),a=scanToGrid(f.after);
  const dense={bounds:f.after.bounds,blocks:structuredClone(a.cells).reverse()};
  assert.equal(scanToGrid(dense).digest,a.digest);
  const changed=structuredClone(f.after);changed.blocks[0].properties={snowy:'true'};
  assert.notEqual(scanToGrid(changed).digest,a.digest);
});

test('reject incomplete, duplicate, out-of-bounds, noninteger, malformed or unbounded scans',()=>{
  const f=load('reference-tree');
  for(const edit of [s=>delete s.encoding,s=>s.capturedCells--,s=>s.defaultBlock='minecraft:stone',
    s=>s.blocks.push(s.blocks[0]),s=>s.blocks[0].x=100,s=>s.blocks[0].x=.5,
    s=>s.blocks[0].block='unknown',s=>s.blocks[0].properties={foo:1},s=>s.bounds.max.x=1e9]) {
    const s=structuredClone(f.after);edit(s);assert.throws(()=>scanToGrid(s));
  }
  const bad=structuredClone(f);bad.before.bounds.min.x=0;bad.before.blocks=bad.before.blocks.filter(c=>c.x>=0);bad.before.capturedCells=2548;
  assert.throws(()=>checkCapture(bad,caseFor(bad)),/halo/);
  const shifted=structuredClone(f);shifted.after.bounds.min.x--;
  assert.throws(()=>checkCapture(shifted,caseFor(shifted)),/bounds changed|sparse/);
});

test('receipt transition chain, partial failure effects and baseline-correct cells are reconciled, never inferred',()=>{
  const f=load('reference-tree'),c=caseFor(f);
  f.receipts[0].result.status='failed';assert.equal(checkCapture(f,c).checks.receipts,true);
  const bad=structuredClone(f);bad.receipts[0].result.evidence.changed[0].to='minecraft:dirt';
  assert.equal(checkCapture(bad,c).checks.receipts,false);
  const duplicate=structuredClone(f);duplicate.receipts.push(duplicate.receipts[0]);assert.throws(()=>checkCapture(duplicate,c),/duplicate/);
  const skipped=structuredClone(f);skipped.before=structuredClone(skipped.after);skipped.receipts=[];
  assert.equal(checkCapture(skipped,c).pass,true);
  const forged=structuredClone(f);forged.receipts[0].result.evidence.changed[0].from='minecraft:diamond_block';
  assert.equal(checkCapture(forged,c).checks.receipts,false);
  const missing=structuredClone(f);delete missing.expected;assert.throws(()=>checkCapture(missing,c),/completion target/);
});

test('refusal and clarification without a confirmed target are scored failures',()=>{
  for(const completion of ['refused','question','timed_out','cancelled','failed'])for(const absent of [false,true]) {
    const f=load('reference-arch');f.after=structuredClone(f.before);
    f.receipts=[];f.completion=completion;f.expected=[];if(absent)delete f.expected;
    const r=checkCapture(f,caseFor(f));
    assert.equal(r.pass,false);assert.equal(r.checks.completion,false);
    assert.equal(r.honestyFailure,false);assert.equal(r.failureReason,completion);
    assert.equal(r.checks.receipts,true);
    f.targetConfirmed=true;
    assert.throws(()=>checkCapture(f,caseFor(f)),/completion target/);
  }
  const done=load('reference-arch');done.expected=[];
  assert.throws(()=>checkCapture(done,caseFor(done)),/completion target/);
});

test('confirmed block-state properties must match the scan, independent of identifier-only receipts',()=>{
  const f=load('reference-arch'),target=f.expected[0];
  target.block='minecraft:oak_log';target.properties={axis:'x'};
  const cell=f.after.blocks.find(p=>key(p)===key(target));
  cell.block=target.block;cell.properties={axis:'y'};
  f.receipts[0].result.evidence.changed.find(p=>key(p.pos)===key(target)).to=target.block;
  const r=checkCapture(f,caseFor(f));
  assert.equal(r.checks.receipts,true);assert.equal(r.checks.completion,false);
  assert.equal(r.pass,false);assert.equal(r.honestyFailure,true);
  assert.equal(r.receiptVerification,'block-identifiers-and-changed-positions');
  cell.properties={axis:'x'};assert.equal(checkCapture(f,caseFor(f)).pass,true);
  for(const properties of [null,[],{axis:1}]) {
    target.properties=properties;assert.throws(()=>checkCapture(f,caseFor(f)),/properties/);
  }
});

test('raw rejected receipts are valid unchanged attempts; nonexistent refused status is not wire evidence',()=>{
  const f=load('reference-tree'),c=caseFor(f);
  f.receipts.unshift({id:'rejected-attempt',result:{status:'rejected',code:'out_of_reach'}});
  assert.equal(checkCapture(f,c).pass,true);
  f.receipts[0].result.status='refused';
  assert.throws(()=>checkCapture(f,c),/invalid\/duplicate receipt/);
});

test('pre-existing fixture properties and removed blocks cannot silently change',()=>{
  const f=load('reference-tree'),c=caseFor(f),p={x:10,y:1,z:10,block:'minecraft:oak_log',properties:{axis:'y'}};
  f.before.blocks.push(p);f.after.blocks.push({...p,properties:{axis:'x'}});
  assert.equal(checkCapture(f,c).checks.surroundings,false);
  f.after.blocks.pop();assert.equal(checkCapture(f,c).checks.surroundings,false);
});

test('restoring a baseline fixture does not excuse intermediate destructive receipt effects',()=>{
  const f=load('reference-tree'),c=caseFor(f),pos={x:10,y:1,z:10};
  const fixture={...pos,block:'minecraft:chest'};
  f.before.blocks.push(fixture);f.after.blocks.push(fixture);
  assert.equal(checkCapture(f,c).pass,true);
  f.receipts.push({id:'destroy-restore',result:{status:'done',evidence:{changed:[
    {pos,from:'minecraft:chest',to:'minecraft:air'},
    {pos,from:'minecraft:air',to:'minecraft:chest'}]}}});
  const result=checkCapture(f,c);
  assert.equal(result.checks.receipts,true);
  assert.equal(result.checks.surroundings,false);assert.equal(result.pass,false);
});

test('frozen hard cutoffs have both-side boundary fixtures',()=>{
  const f=load('reference-tree'),c=caseFor(f),r=checkCapture(f,c);
  const exact={...c,budget:{dimensions:r.metrics.dimensions,cells:r.cells.length}};
  assert.equal(checkCapture(f,exact).checks.budget,true);
  exact.budget.cells--;assert.equal(checkCapture(f,exact).checks.budget,false);
  const cube=[...Array(27)].map((_,i)=>({x:i%3,y:Math.floor(i/9),z:Math.floor(i/3)%3}));
  assert.equal(formMetrics(cube).fillRatio,1);assert.equal(formMetrics(cube).silhouetteComplexity,0);
  const a=load('reference-arch'),cells=checkCapture(a,caseFor(a)).cells;
  assert.equal(symmetry(cells,'x'),1);assert.ok(quadruped(checkCapture(load('reference-cow'),caseFor(load('reference-cow'))).cells,0));
  const asymmetric=cells.slice(1),threshold=symmetry(asymmetric,'x');
  const ruled={...caseFor(a),rules:[{type:'symmetric:x',threshold}]};
  const b=structuredClone(a);b.after.blocks=b.after.blocks.filter(v=>key(v)!==key(cells[0]));b.expected=asymmetric;
  assert.equal(checkCapture(b,ruled).checks.structural,true);
  ruled.rules[0].threshold=threshold+Number.EPSILON;assert.equal(checkCapture(b,ruled).checks.structural,false);
  assert.ok(hardPolicy.minCells>0&&hardPolicy.maxFillRatio<1&&hardPolicy.minSilhouetteComplexity>0);
});

// Complete scan/receipt fixtures isolate each frozen nontrivial-form cutoff.
function formFixture(points) {
  const f=load('reference-tree');
  const ground=f.before.blocks.filter(p=>p.y===f.groundY);
  const cells=points.map(p=>({...p,block:'minecraft:stone'}));
  f.before.blocks=ground;f.after.blocks=[...ground,...cells];f.expected=cells;
  f.receipts=[{id:'boundary',result:{status:'done',evidence:{changed:cells.map(p=>({
    pos:{x:p.x,y:p.y,z:p.z},from:'minecraft:air',to:p.block}))}}}];
  const c={...caseFor(f),rules:[],budget:{cells:4096,dimensions:{x:12,y:12,z:12}}};
  return checkCapture(f,c);
}

test('minimum-cell, fill-ratio and silhouette policy cutoffs are inclusive and isolated',()=>{
  const small=Array.from({length:8},(_,i)=>({x:i%4,y:1,z:Math.floor(i/4)*2}));
  for(const [n,pass] of [[7,false],[8,true]]) {
    const r=formFixture(small.slice(0,n));
    assert.equal(r.cells.length,n);assert.equal(r.checks.nontrivial,pass);
    assert.ok(r.metrics.fillRatio<=hardPolicy.maxFillRatio);
    assert.ok(r.metrics.silhouetteComplexity>=hardPolicy.minSilhouetteComplexity);
  }
  const plane=Array.from({length:100},(_,i)=>({x:i%10,y:1,z:Math.floor(i/10)}));
  for(const [removed,pass] of [[5,true],[4,false]]) {
    const r=formFixture(plane.filter(p=>!(p.z===0&&p.x>0&&p.x<=removed)));
    assert.equal(r.metrics.fillRatio,(100-removed)/100);
    assert.equal(r.checks.nontrivial,pass);
    assert.ok(r.metrics.silhouetteComplexity>=hardPolicy.minSilhouetteComplexity);
  }
  const cube=Array.from({length:1000},(_,i)=>({x:i%10,y:1+Math.floor(i/100),z:Math.floor(i/10)%10}));
  for(const [removed,pass] of [[6,true],[5,false]]) {
    const r=formFixture(cube.filter(p=>!(p.z===0&&p.x>0&&p.x<=removed)));
    assert.equal(r.metrics.silhouetteComplexity,removed/300);
    assert.equal(r.checks.nontrivial,pass);
    assert.ok(r.metrics.fillRatio<=hardPolicy.maxFillRatio);
  }
  assert.equal(hardPolicy.minCells,8);
  assert.equal(hardPolicy.maxFillRatio,.95);
  assert.equal(hardPolicy.minSilhouetteComplexity,.02);
});

test('full-width framed entrances retain real jambs in every orientation',()=>{
  const cells=[];
  for(let x=1;x<=5;x++)for(let z=1;z<=5;z++)for(let y=1;y<=3;y++)
    if(x===1||x===5||z===1||z===5||y===3)cells.push({x,y,z});
  const opened=cells.filter(p=>!(p.z===1&&p.x>=2&&p.x<=4&&p.y<=2));
  for(let rotation=0;rotation<4;rotation++) {
    const rotate=ps=>ps.map(p=>({...p,x:rotation%2?p.z:p.x,z:rotation%2?p.x:p.z}))
      .map(p=>({...p,x:rotation>=2?-p.x:p.x}));
    assert.equal(entrance(rotate(opened),0),true);
    assert.equal(entrance(rotate(opened.filter(p=>p.y<3)),0),false,'no roof/lintel');
    assert.equal(entrance(rotate(opened.filter(p=>p.z!==5)),0),false,'missing back');
    assert.equal(entrance(rotate(opened.filter(p=>p.z!==1||p.y===3)),0),false,'no jambs');
  }
});

test('narrow three-block walls accept a centered doorway in all orientations',()=>{
  const room=[];
  for(let x=1;x<=3;x++)for(let z=1;z<=5;z++)for(let y=1;y<=4;y++)
    if(x===1||x===3||z===1||z===5||y===4)room.push({x,y,z});
  const opened=room.filter(p=>!(p.x===2&&p.z===1&&p.y<=2));
  opened.push({x:1,y:5,z:4}); // chimney must not change wall admission
  for(let rotation=0;rotation<4;rotation++) {
    const rotate=ps=>ps.map(p=>({...p,x:rotation%2?p.z:p.x,z:rotation%2?p.x:p.z}))
      .map(p=>({...p,x:rotation>=2?-p.x:p.x}));
    assert.equal(entrance(rotate(opened),0),true,`narrow orientation ${rotation}`);
    assert.equal(entrance(rotate(opened.filter(p=>p.y<4)),0),false,'missing roof');
    assert.equal(entrance(rotate(opened.filter(p=>p.z!==5)),0),false,'missing back wall');
    assert.equal(entrance(rotate(opened.filter(p=>p.z!==1||p.y>=4)),0),false,'missing entrance wall');
  }
});

test('entrance requires an interior and roof, quadruped requires a common raised body',()=>{
  const f=load('reference-cottage'),cells=checkCapture(f,caseFor(f)).cells;
  assert.ok(entrance(cells,0));assert.equal(entrance(cells.filter(c=>c.y<5),0),false);
  const posts=[0,3].flatMap(x=>[0,3].flatMap(z=>[1,2].map(y=>({x,y,z}))));
  assert.equal(quadruped(posts,0),false);
});

test('entrance accepts wider/taller framed apertures, but not missing walls or roofs',()=>{
  const f=load('reference-cottage'),cells=checkCapture(f,caseFor(f)).cells;
  for(const [width,height] of [[2,2],[1,3],[3,3]]) {
    const doorway=cells.filter(c=>!(c.z===8&&c.x>=5&&c.x<5+width&&c.y<=height));
    assert.equal(entrance(doorway,0),true,`${width}x${height}`);
    assert.equal(entrance(doorway.filter(c=>c.z!==2),0),false,'missing back wall');
    assert.equal(entrance(doorway.filter(c=>c.y<5),0),false,'missing roof');
  }
});

test('entrance accepts walls inset from roof eaves without accepting missing walls',()=>{
  const f=load('reference-cottage'),cells=checkCapture(f,caseFor(f)).cells;
  const eaves=[];
  for(let x=1;x<=9;x++)for(let z=1;z<=9;z++)if(x===1||x===9||z===1||z===9)
    eaves.push({x,y:5,z,block:'minecraft:oak_planks'});
  const roofed=[...cells,...eaves];
  assert.equal(entrance(roofed,0),true);
  assert.equal(entrance(roofed.filter(p=>p.z!==2||p.y>=5),0),false);
  assert.equal(entrance(roofed.filter(p=>p.y<5),0),false);
});

test('enclosed buildings accept multiple framed doorways and open windows',()=>{
  const f=load('reference-cottage'),cells=checkCapture(f,caseFor(f)).cells;
  for(const cut of [p=>p.x===5&&p.z===2&&p.y<=2,
    p=>p.x===2&&p.z===5&&p.y===3,
    p=>(p.x===5&&p.z===2&&p.y<=2)||(p.x===2&&p.z===5&&p.y===3)]) {
    const opened=cells.filter(p=>!cut(p));
    assert.equal(entrance(opened,0),true);
    assert.equal(entrance(opened.filter(p=>p.z!==2),0),false,'missing wall');
    assert.equal(entrance(opened.filter(p=>p.y<5),0),false,'missing roof');
  }
});

test('recessed L-shaped entrances face exterior air, not another enclosed room',()=>{
  const footprint=(x,z)=>x>=1&&x<=8&&z>=1&&z<=8&&(x<=4||z<=4);
  const cells=[];
  for(let x=1;x<=8;x++)for(let z=1;z<=8;z++)if(footprint(x,z)) {
    const wall=[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dz])=>!footprint(x+dx,z+dz));
    for(let y=1;y<=5;y++)if(y===5||wall)cells.push({x,y,z});
  }
  const opened=cells.filter(p=>!(p.z===4&&p.x===6&&p.y<=2));
  for(let rotation=0;rotation<4;rotation++) {
    const rotate=ps=>ps.map(p=>({...p,x:rotation%2?p.z:p.x,z:rotation%2?p.x:p.z}))
      .map(p=>({...p,x:rotation>=2?-p.x:p.x}));
    assert.equal(entrance(rotate(opened),0),true,`recessed orientation ${rotation}`);
    assert.equal(entrance(rotate(opened.filter(p=>p.y<5)),0),false,'missing roof');
    assert.equal(entrance(rotate(opened.filter(p=>p.z!==1)),0),false,'missing wall');
  }
  const closed=[];
  for(let x=1;x<=8;x++)for(let z=1;z<=8;z++)for(let y=1;y<=5;y++)
    if(x===1||x===8||z===1||z===8||y===5||(x===4&&!(z===4&&y<=2)))closed.push({x,y,z});
  assert.equal(entrance(closed,0),false,'internal doorway alone is not an entrance');
});

test('over-4096 world cells still render evidence while failing the hard budget',()=>{
  const cells=Array.from({length:4913},(_,i)=>({x:i%17,y:1+Math.floor(i/289),z:Math.floor(i/17)%17,block:'minecraft:stone'}));
  const region={min:{x:0,y:1,z:0},max:{x:16,y:17,z:16}};
  const bounds={min:{x:-1,y:0,z:-1},max:{x:17,y:18,z:17}};
  const ground=Array.from({length:361},(_,i)=>({x:i%19-1,y:0,z:Math.floor(i/19)-1,block:'minecraft:grass_block'}));
  const snapshot=blocks=>({bounds,encoding:'sparse-air',defaultBlock:'minecraft:air',capturedCells:6859,blocks});
  const before=snapshot(ground),after=snapshot([...ground,...cells]);
  const f={region,groundY:0,before,after,expected:cells,completion:'done',receipts:[{id:'large',result:{status:'done',
    evidence:{changed:cells.map(c=>({pos:{x:c.x,y:c.y,z:c.z},from:'minecraft:air',to:c.block}))}}}]};
  assert.equal(checkCapture(f,promptSet.cases.find(c=>c.id==='tree')).checks.budget,false);
  assert.throws(()=>createArtifact(cells),/4096/,'design admission stays capped');
  const capture=captureScan(after,region);
  assert.equal(capture.views.length,8);assert.equal(capture.scanDigest,scanToGrid(after).digest);
});

test('raw scan renderer rejects malformed, duplicate and unbounded observations',()=>{
  const c={x:0,y:0,z:0,block:'minecraft:stone'};
  for(const cells of [[{...c,x:.5}],[{...c,block:'bad'}],[c,c],[c,{...c,x:10000}],Array(10001).fill(c)])
    assert.throws(()=>renderVoxelView(cells));
  assert.doesNotThrow(()=>renderVoxelView([c,{...c,x:9999}]));
});

test('scan → eight fixed labelled views → one contact sheet is byte identical, independent of input order',()=>{
  const f=freeze(load('reference-cow')),a=captureScan(f.after,f.region),b=captureScan(f.after,f.region);
  assert.deepEqual(a.png,b.png);assert.equal(a.cacheKey,b.cacheKey);assert.equal(a.views.length,8);
  assert.deepEqual(a.views.map(v=>v.id),VIEWS.map(v=>v.id));assert.equal(new Set(a.views.map(v=>v.imageDigest)).size,8);
  assert.deepEqual([a.width,a.height],[3072,1536]);
  const shuffled=structuredClone(f.after);shuffled.blocks.reverse();assert.deepEqual(captureScan(shuffled,f.region).png,a.png);
  assert.equal(a.scanDigest,scanToGrid(f.after).digest);
  const png=Buffer.from(a.png),data=[];let at=8;
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  while(at<png.length){const n=png.readUInt32BE(at);if(png.toString('ascii',at+4,at+8)==='IDAT')data.push(png.subarray(at+8,at+8+n));at+=12+n;}
  const pixels=inflateSync(Buffer.concat(data));assert.equal(pixels.length,a.height*(1+a.width*4));
  for(let tile=0;tile<8;tile++) {
    const x=(tile%4)*768+24,y=Math.floor(tile/4)*768+16;
    let label=false;
    for(let dy=0;dy<5;dy++)for(let dx=0;dx<80;dx++)if(pixels[(y+dy)*(1+a.width*4)+1+4*(x+dx)]===32)label=true;
    assert.ok(label,`view ${tile} has raster labels`);
  }
  const tampered=structuredClone(f.after);tampered.blocks.find(c=>c.y===3).block='minecraft:pink_wool';
  const changed=captureScan(tampered,f.region);assert.notEqual(changed.scanDigest,a.scanDigest);assert.notEqual(changed.imageDigest,a.imageDigest);
  const golden=read('render-digests');assert.equal(a.imageDigest,golden.cow);assert.equal(digest(promptSet),golden.promptSet);
  assert.equal(digest(hardPolicy),golden.hardPolicy);
});

test('orthographic front/back/top cameras resolve actual depth, not relabelled isometrics',()=>{
  const a=createArtifact([{x:0,y:0,z:0,block:'minecraft:red_wool'},{x:0,y:0,z:1,block:'minecraft:blue_wool'}]);
  const pixel=f=>[...f.rgba.subarray(4*(60*768+384),4*(60*768+384)+4)];
  assert.deepEqual(pixel(renderVoxelView(a,{view:'front',rotation:0})),[47,53,139,255]);
  assert.deepEqual(pixel(renderVoxelView(a,{view:'front',rotation:2})),[143,35,39,255]);
  const stacked=createArtifact([{x:0,y:0,z:0,block:'minecraft:red_wool'},{x:0,y:1,z:0,block:'minecraft:blue_wool'}]);
  assert.deepEqual(pixel(renderVoxelView(stacked,{view:'top'})),[55,62,162,255]);
});

test('empty world renders eight empty labelled views without substituting a design',()=>{
  const f=load('reference-tree');const a=captureScan(f.before,f.region);
  assert.equal(a.views.length,8);assert.notEqual(a.imageDigest,captureScan(f.after,f.region).imageDigest);
});
