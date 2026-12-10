import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {checkCastle} from '../test-support/creative-castle.js';
import {createArtifact,compileDesign,parseDesign,validateArtifact,toBuildParams,LIMITS} from '../design/index.js';
import {renderDesign} from '../design/render.js';
import {expandBuild} from '../core/build-shapes.js';
import {FIGURES,checkFigure} from '../../evals/creative-design/rubric.mjs';
import {loadFigure,evaluateFigures} from '../../evals/creative-design/run.mjs';

const block='minecraft:stone';
const box=(extra={})=>({id:'part',op:'box',min:[0,0,0],size:[3,3,3],block,...extra});
const program=(...parts)=>({version:1,parts});
const run=(...parts)=>compileDesign(program(...parts));
const at=(a,x,y,z)=>a.cells.find(c=>c.x===x&&c.y===y&&c.z===z);
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);for(const c of Object.values(v))freeze(c);}return v;};
function pngPixels(png) {
  assert.deepEqual([...png.slice(0,8)],[137,80,78,71,13,10,26,10]);
  const b=Buffer.from(png),data=[];let at=8,width,height;
  while(at<b.length) {
    const size=b.readUInt32BE(at),type=b.toString('ascii',at+4,at+8);
    if(type==='IHDR'){width=b.readUInt32BE(at+8);height=b.readUInt32BE(at+12);}
    if(type==='IDAT')data.push(b.subarray(at+8,at+8+size));at+=12+size;
  }
  const scan=inflateSync(Buffer.concat(data));assert.equal(scan.length,height*(1+width*4));
  const rgba=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++){assert.equal(scan[y*(1+width*4)],0);rgba.set(scan.subarray(y*(1+width*4)+1,(y+1)*(1+width*4)),y*width*4);}
  return {width,height,rgba};
}

test('DSL determinism, frozen inputs, canonical ordering and revision identity',()=>{
  const p=freeze(loadFigure('cow')),before=JSON.stringify(p),a=compileDesign(p);
  assert.equal(JSON.stringify(p),before);assert.deepEqual(compileDesign(p),a);
  assert.deepEqual(parseDesign(JSON.stringify(p)),a);
  assert.deepEqual(createArtifact([...a.cells].reverse()),a);
  assert.equal(Object.values(a.materials).reduce((a,b)=>a+b,0),a.cells.length);
  assert.deepEqual(a.dimensions,{x:16,y:10,z:6});
  assert.notEqual(run(box({block:'minecraft:dirt'})).revision,run(box()).revision);
  assert.notEqual(run(box({translate:[1,0,0]})).revision,run(box()).revision);
});

test('primitive occupancy, one-cell cases, sphere dimensions and six-neighbour shells',()=>{
  assert.equal(run(box()).cells.length,27);
  assert.equal(run(box({shell:true})).cells.length,26);
  for(const op of ['ellipsoid','sphere','cylinder','cone']) {
    const a=run(box({op,size:[7,7,7]})),shell=run(box({op,size:[7,7,7],shell:true}));
    assert.ok(a.cells.length>shell.cells.length,op);assert.ok(at(a,3,3,3),op);assert.ok(!at(shell,3,3,3),op);
    assert.equal(run(box({op,size:[1,1,1]})).cells.length,1,op);
  }
  assert.ok(run(box({op:'cylinder',size:[7,7,7]})).cells.length>run(box({op:'sphere',size:[7,7,7]})).cells.length);
  const cone=run(box({op:'cone',size:[7,7,7]}));
  assert.ok(cone.cells.filter(c=>c.y===0).length>cone.cells.filter(c=>c.y===6).length);
  assert.throws(()=>run(box({op:'sphere',size:[3,4,3]})),/equal dimensions/);
  for(const to of [[3,0,0],[0,3,0],[0,0,3],[3,3,3],[-3,-3,-3],[0,0,0]]) {
    const a=run({id:'line',op:'line',from:[0,0,0],to,block});
    assert.ok(at(a,...to));assert.equal(a.cells.length,Math.max(...to.map(Math.abs))+1);
  }
});

test('per-part material, last-writer union, mirror symmetry, nested translate and volumetric scale',()=>{
  const a=run(box({size:[1,1,1]}),box({id:'patch',size:[1,1,1],block:'minecraft:dirt'}));
  assert.equal(a.cells.length,1);assert.equal(a.cells[0].block,'minecraft:dirt');assert.equal(a.cells[0].part,'patch');
  const group={id:'group',op:'group',children:[box({min:[1,0,0],size:[1,1,1]})],mirror:{axis:'x',at:0,keep:true},scale:[2,1,2],translate:[4,2,3]};
  const b=run(group);assert.equal(b.cells.length,8);assert.ok(at(b,2,2,3));assert.ok(at(b,7,2,4));
  assert.deepEqual(b.dimensions,{x:6,y:1,z:2});
  assert.equal(run(box({min:[0,0,0],size:[1,1,1],mirror:{axis:'x',at:0,keep:true}})).cells.length,1);
  assert.ok(at(run(box({min:[1,0,0],size:[1,1,1],mirror:{axis:'x',at:0}})),-1,0,0));
});

test('hard cell limit at exactly 4096; transforms, unions and individual primitives cannot bypass it',()=>{
  assert.equal(run(box({size:[16,16,16]})).cells.length,LIMITS.cells);
  assert.throws(()=>run(box({size:[17,16,16]})),/cell cap/);
  assert.throws(()=>run(box({size:[16,16,16],scale:[2,1,1]})),/cell cap/);
  assert.throws(()=>run(box({min:[1,0,0],size:[16,16,16],mirror:{axis:'x',at:0,keep:true}})),/cell cap/);
  assert.throws(()=>run(box({size:[16,16,16]}),box({id:'extra',min:[30,0,0],size:[1,1,1]})),/cell cap/);
  assert.throws(()=>createArtifact(Array.from({length:4097},(_,x)=>({x,y:0,z:0,block}))),/4096/);
});

test('bounded work, nesting, dimensions, coordinates, JSON and strict operation fields',()=>{
  let nested=box();for(let i=0;i<9;i++)nested={id:'g'+i,op:'group',children:[nested]};
  assert.throws(()=>run(nested),/program cap/);
  assert.throws(()=>run(...Array.from({length:129},(_,i)=>box({id:'p'+i,size:[1,1,1]}))),/program cap/);
  assert.throws(()=>run(box({min:[128,0,0]})),/coordinate cap/);
  assert.throws(()=>run(box({size:[1,1,1],translate:[128,0,0]}),box({id:'far',min:[-128,0,0],size:[1,1,1]})),/dimension cap/);
  // Tiny outputs from expensive overlapping shell scans still consume work.
  assert.throws(()=>run(...Array.from({length:66},(_,i)=>box({id:'s'+i,size:[16,16,16],shell:true}))),/work cap/);
  for(const p of [box({op:'eval'}),box({size:[0,1,1]}),box({size:[1.5,1,1]}),box({size:[Infinity,1,1]}),
    box({shell:'true'}),box({block:'minecraft:oak_stairs[facing=east]'}),box({scale:[0,1,1]}),box({mirror:{axis:'q',at:0}}),
    box({children:[]}),box({url:'https://example.com'}),box({min:[0,0,NaN]})])assert.throws(()=>run(p));
  assert.throws(()=>run(box(),box()),/duplicate part/);
  assert.throws(()=>compileDesign({version:2,parts:[box()]}));
  assert.throws(()=>parseDesign('globalThis.effect = true'));
  assert.throws(()=>parseDesign(' '.repeat(131073)),/JSON cap/);
  assert.throws(()=>parseDesign('{"version":1,"parts":[],"__proto__":{}}'));
  assert.throws(()=>run(box({block:'../../secret'})));
});

test('artifact boundary refuses duplicates, empty/noninteger cells and tampered bill/revision/bounds',()=>{
  const a=run(box());assert.deepEqual(validateArtifact(a),a);
  assert.throws(()=>createArtifact([]));assert.throws(()=>createArtifact([a.cells[0],a.cells[0]]),/duplicate/);
  assert.throws(()=>createArtifact([{x:.5,y:0,z:0,block}]),/coordinate/);
  for(const change of [b=>b.cells[0].block='minecraft:dirt',b=>b.materials[block]++,b=>b.dimensions.x++,
    b=>b.bounds.min.x--,b=>b.revision+='x',b=>b.version=2]) {
    const b=structuredClone(a);change(b);assert.throws(()=>validateArtifact(b),/mismatch/);assert.throws(()=>renderDesign(b));
  }
});

test('explicit world translation reuses typed build validation without stock or authority invention',()=>{
  const a=run(box()),context={origin:{x:10,y:78,z:20},source:{x:0,y:78,z:0},claim:{min:{x:10,y:78,z:20},max:{x:12,y:80,z:22}}};
  const result=toBuildParams(freeze(a),freeze(context));
  assert.deepEqual(result.placements,expandBuild(result));assert.equal(result.placements.length,27);
  assert.ok(result.placements.every(p=>!Object.hasOwn(p,'part')&&p.y>=78));
  assert.throws(()=>toBuildParams(a,{...context,source:context.origin}),/invalid, duplicate/);
  assert.throws(()=>toBuildParams(a,{...context,origin:{x:12,y:78,z:20}}),/outside claim/);
  assert.throws(()=>toBuildParams(a,{origin:{x:0,y:2045,z:0},source:context.source}),/invalid, duplicate/);
  assert.throws(()=>toBuildParams(run(box({block:'minecraft:command_block'})),{origin:context.origin,source:context.source}),/draft only/);
  const cow=toBuildParams(compileDesign(loadFigure('cow')),{origin:{x:0,y:78,z:0},source:{x:-6,y:78,z:7}});
  assert.equal(cow.placements.length,362);
});

test('four fixed transparent views: PNG validity, deterministic bytes, metadata and no clipping',()=>{
  const a=freeze(run(box({min:[-64,-64,-64],size:[1,1,1]}),box({id:'other',min:[63,63,63],size:[1,1,1]})));
  const frames=renderDesign(a);assert.deepEqual(frames.map(f=>f.azimuth),[0,90,180,270]);
  const second=renderDesign(a);
  frames.forEach((f,i)=>{
    assert.deepEqual(f.png,second[i].png);assert.equal(f.revision,a.revision);assert.deepEqual(f.materials,a.materials);
    assert.equal(f.draft,true);assert.equal(f.availableStock,null);
    const {width,height,rgba}=pngPixels(f.png);assert.equal(width,768);assert.equal(height,768);
    assert.ok(rgba.some((v,i)=>i%4===3&&v===255),'visible voxels and labels');
    assert.equal(rgba[3],0,'transparent background');
    for(let x=0;x<width;x++){assert.equal(rgba[4*x+3],0);assert.equal(rgba[4*((height-1)*width+x)+3],0);}
    for(let y=0;y<height;y++){assert.equal(rgba[4*y*width+3],0);assert.equal(rgba[4*(y*width+width-1)+3],0);}
  });
  for(const block of ['minecraft:unknown','minecraft:constructor']) {
    const unknown=renderDesign(parseDesign(JSON.stringify(program(box({block})))));
    assert.equal(unknown.length,4);
    for(const frame of unknown) {
      assert.deepEqual(frame.unmappedColours,[block]);
      const {rgba}=pngPixels(frame.png);
      assert.ok(rgba.some((v,i)=>i%4===0&&v===255&&rgba[i+1]===0&&rgba[i+2]===255&&rgba[i+3]===255),'magenta fallback face');
    }
  }
});

test('six recorded programs pass structural rubric and all 24 committed PNG goldens',()=>{
  const results=evaluateFigures();assert.deepEqual(results.map(r=>r.name),FIGURES);
  assert.equal(results.reduce((n,r)=>n+r.views,0),24);
});

const castleRoot=new URL('../../evals/recordings/creative-design/',import.meta.url);
const castle=()=>compileDesign(JSON.parse(readFileSync(new URL('castle.json',castleRoot),'utf8')));

test('full enclosing castle: four fixed views, desired bill, explicit world conversion',()=>{
  const a=freeze(castle());checkCastle(a);
  assert.deepEqual(a.dimensions,{x:17,y:9,z:17});
  assert.equal(Object.values(a.materials).reduce((n,v)=>n+v,0),a.cells.length);
  for(const frame of renderDesign(a)) {
    assert.deepEqual(frame.png,new Uint8Array(readFileSync(new URL(`castle-${frame.azimuth}.png`,castleRoot))));
    assert.equal(frame.revision,a.revision);assert.equal(frame.draft,true);
    assert.equal(frame.availableStock,null);assert.deepEqual(frame.materials,a.materials);
  }
  assert.equal(toBuildParams(a,{origin:{x:20,y:78,z:20},source:{x:0,y:78,z:0},
    claim:{min:{x:20,y:78,z:20},max:{x:36,y:86,z:36}}}).placements.length,a.cells.length);
});

test('castle cannot pass with missing walls, closed entrance, filled courtyard or truncated towers',()=>{
  const a=castle(),without=predicate=>createArtifact(a.cells.filter(c=>!predicate(c)));
  assert.throws(()=>checkCastle(without(c=>c.x===0&&c.y===2&&c.z===8)),/enclosing walls/);
  assert.throws(()=>checkCastle(without(c=>c.x===8&&c.y===3&&c.z===0)),/lintel/);
  assert.throws(()=>checkCastle(createArtifact([...a.cells,{x:8,y:1,z:0,block}])),/open entrance/);
  assert.throws(()=>checkCastle(createArtifact([...a.cells,{x:8,y:1,z:8,block}])),/open courtyard/);
  assert.throws(()=>checkCastle(without(c=>c.x>=14&&c.z>=14&&c.y===6)),/raised towers/);
  assert.throws(()=>checkCastle(without(c=>c.x===14&&c.y===8&&c.z===14)),/battlements/);
  // Renaming all parts cannot make a bad design pass or a good design fail.
  checkCastle(createArtifact(a.cells.map(c=>({...c,part:'data-only'}))));
});

test('solid-box cow and degraded fixtures cannot pass structural checks',()=>{
  const solid=run(box({size:[14,10,6],block:'minecraft:iron_block'}));
  assert.throws(()=>checkFigure('cow',solid),/differentiated materials/);
  const colouredBox=createArtifact(solid.cells.map(c=>({...c,block:c.x===0?'minecraft:stone':c.block})));
  assert.throws(()=>checkFigure('cow',colouredBox),/four separated ground contacts/);
  const cow=compileDesign(loadFigure('cow'));
  assert.throws(()=>checkFigure('cow',createArtifact(cow.cells.map(c=>({...c,block})))),/materials/);
  const missingLeg=createArtifact(cow.cells.filter(c=>!(c.x<2&&c.z<2&&c.y<3)));
  assert.throws(()=>checkFigure('cow',missingLeg),/ground contacts/);
  for(const [name,remove] of [['cow',c=>c.x>=12],['pig',c=>c.x>=12],['castle-tower',c=>c.y>=12],
    ['tree',c=>c.x<0||c.x>1],['dragon',c=>c.z<0||c.z>6],['chair',c=>c.y>4]]) {
    const a=compileDesign(loadFigure(name));assert.throws(()=>checkFigure(name,createArtifact(a.cells.filter(c=>!remove(c)))),name);
  }
});
