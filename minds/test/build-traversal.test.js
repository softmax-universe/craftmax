import test from 'node:test';
import assert from 'node:assert/strict';
import {expandBuild,cellKey} from '../core/build-shapes.js';
const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+Math.abs(a.z-b.z);
const travel=cells=>cells.slice(1).reduce((d,p,i)=>d+distance(cells[i],p),0);
for(const width of [3,4]) for(const shape of ['floor','wall','hut','pyramid']) {
  if(shape==='pyramid' && width%2===0)continue;
  test(`${shape} width ${width}: exact cells, bottom-up and less travel than raster`,()=>{
    const size={floor:{width,depth:6},wall:{width,height:4},hut:{width,depth:6,height:4},pyramid:{width,depth:width,height:2}}[shape];
    const params={source:{x:-2,y:0,z:-2},origin:{x:0,y:1,z:0},shape,size,block:'minecraft:dirt'};
    const cells=expandBuild(params), expected=[];
    const {width:w=1,depth=1,height=1}=size;
    for(let y=0;y<height;y++)for(let x=0;x<w;x++)for(let z=0;z<depth;z++) {
      if(shape==='hut'&&y>0&&y<height-1&&x>0&&x<w-1&&z>0&&z<depth-1)continue;
      if(shape==='pyramid'&&(x<y||z<y||x>=w-y||z>=depth-y))continue;
      expected.push({x,y:y+1,z,block:params.block});
    }
    assert.deepEqual(new Set(cells.map(cellKey)),new Set(expected.map(cellKey)));
    assert.equal(cells.length,expected.length);
    cells.slice(1).forEach((p,i)=>assert.ok(p.y>=cells[i].y));
    assert.ok(travel(cells)<travel(expected));
    if(shape==='floor'||shape==='wall')assert.equal(travel(cells),cells.length-1);
    assert.deepEqual(expandBuild({source:params.source,placements:[...expected].reverse()}),cells);
  });
}
test('dense wall starts at a nearest corner even when source faces its middle',()=>{
  const cells=expandBuild({source:{x:2,y:0,z:-2},origin:{x:0,y:1,z:0},shape:'wall',size:{width:5,height:3},block:'minecraft:dirt'});
  assert.equal(cells[0].x,0);
  assert.deepEqual(cells.slice(0,5).map(p=>p.x),[0,1,2,3,4]);
  assert.equal(travel(cells),cells.length-1);
});
test('nearest high corner and sparse nearest-neighbor ties are deterministic',()=>{
  const params={source:{x:20,y:0,z:20},origin:{x:0,y:1,z:0},shape:'floor',size:{width:4,depth:6},block:'minecraft:dirt'};
  const cells=expandBuild(params);assert.deepEqual(cells[0],{x:3,y:1,z:5,block:params.block});
  assert.equal(travel(cells),cells.length-1);
  const placements=[{x:0,y:1,z:0},{x:0,y:1,z:8},{x:2,y:1,z:8}].map(p=>({...p,block:params.block}));
  const sparse=expandBuild({source:params.source,placements});
  assert.deepEqual(sparse.map(cellKey),['2,1,8','0,1,8','0,1,0']);
});
