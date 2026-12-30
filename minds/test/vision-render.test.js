import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {BUILD_PALETTE} from '../core/build-palette.js';
import {renderSnapshot,traceSnapshot,RENDER_LIMITS,targetScreen} from '../vision/render.js';
const block=(x,y,z,block='minecraft:gold_block')=>({x,y,z,block});
const camera={eye:{x:.5,y:.5,z:0},yaw:0,pitch:0,width:9,height:7,fov:70};
const origin={x:.5,y:.5,z:.5};
const forward={x:0,y:0,z:1};
function gate() {
  const blocks=[];
  for (let y=0;y<4;y++) for (const x of [-2,2])
    blocks.push(block(x,y,6,x<0?'minecraft:gold_block':'minecraft:blue_wool'));
  for (let x=-1;x<=1;x++) blocks.push(block(x,3,6));
  return {blocks};
}
test('gold-blue gate golden RGB is repeatable and snapshot-order independent',()=>{
  const snapshot=gate(),c={...camera,eye:{x:.5,y:1.5,z:0},width:31,height:21};
  const before=JSON.stringify(snapshot),palette=JSON.stringify(BUILD_PALETTE);
  const frame=renderSnapshot(snapshot,c);
  assert.equal(frame.rgb.length,31*21*3);
  assert.deepEqual(frame,renderSnapshot(snapshot,c));
  assert.deepEqual(frame,renderSnapshot({blocks:[...snapshot.blocks].reverse()},c));
  assert.equal(JSON.stringify(snapshot),before);
  assert.equal(JSON.stringify(BUILD_PALETTE),palette);
  const colours=new Set(Array.from({length:31*21},(_,i)=>[...frame.rgb.slice(i*3,i*3+3)].join(',')));
  assert.deepEqual(colours,new Set(['0,0,0',BUILD_PALETTE['minecraft:gold_block'].join(','),BUILD_PALETTE['minecraft:blue_wool'].join(',')]));
  assert.equal(createHash('sha256').update(frame.rgb).digest('hex'),'cadade61beeb87d1af6c639e299a6859855df358126d14d40affff5e3d7e54d7');
});
test('nearest snapshot voxel occludes far voxel independent of order',()=>{
  const near=block(0,0,2),far=block(0,0,4,'minecraft:blue_wool');
  for (const blocks of [[near,far],[far,near]]) {
    assert.deepEqual(traceSnapshot({blocks},origin,forward),{...near,distance:1.5});
    assert.equal(targetScreen({blocks},camera,{x:.5,y:.5}).block,near.block);
    assert.deepEqual(renderSnapshot({blocks},camera),renderSnapshot({blocks:[near]},camera));
  }
});
test('missing cells, observed air, and snapshot replacement never invent geometry',()=>{
  const gold=block(0,0,2),empty={blocks:[]};
  assert.ok(renderSnapshot({blocks:[gold]},camera).rgb.some(n=>n));
  assert.ok(renderSnapshot(empty,camera).rgb.every(n=>n===0));
  assert.equal(targetScreen(empty,camera,{x:.5,y:.5}),null);
  assert.equal(traceSnapshot({blocks:[block(0,0,1,'minecraft:air'),gold]},origin,forward).z,2);
  assert.equal(traceSnapshot({blocks:[block(2,0,2)]},origin,forward),null);
});
test('axis rays, negative coordinates, inside voxel, distance and step limits',()=>{
  for (const axis of ['x','y','z']) for (const sign of [-1,1]) {
    const cell={x:0,y:0,z:0,[axis]:sign*3},d={x:0,y:0,z:0,[axis]:sign};
    const hit=traceSnapshot({blocks:[{...cell,block:'minecraft:gold_block'}]},origin,d);
    assert.equal(hit[axis],sign*3);
    assert.equal(hit.distance,sign>0?2.5:2.5);
  }
  assert.equal(traceSnapshot({blocks:[block(0,0,0)]},origin,forward).distance,0);
  const snapshot={blocks:[block(0,0,3)]};
  assert.equal(traceSnapshot(snapshot,origin,forward,{maxDistance:2}),null);
  assert.equal(traceSnapshot(snapshot,origin,forward,{maxSteps:3}),null);
  assert.equal(traceSnapshot(snapshot,origin,forward,{maxDistance:2.5,maxSteps:4}).z,3);
  assert.equal(traceSnapshot({blocks:[block(-1,0,0)]},{x:0,y:.5,z:.5},{x:-1,y:0,z:0}).distance,0);
});
test('negative boundary origins never hit the face-only voxel behind them',()=>{
  for (const axis of ['x','y','z']) for (const boundary of [-2,0,3]) {
    const eye={x:.5,y:.5,z:.5,[axis]:boundary},d={x:0,y:0,z:0,[axis]:-1};
    const behind={x:0,y:0,z:0,[axis]:boundary,block:'minecraft:gold_block'};
    const ahead={...behind,[axis]:boundary-1,block:'minecraft:blue_wool'};
    assert.equal(traceSnapshot({blocks:[behind]},eye,d),null);
    assert.deepEqual(traceSnapshot({blocks:[behind,ahead]},eye,d),{...ahead,distance:0});
  }
  for (const d of [{x:-1,y:-1,z:0},{x:-1,y:-1,z:-1}]) {
    const eye={x:0,y:0,z:0},behind=block(0,0,0),ahead=block(-1,-1,d.z<0?-1:0,'minecraft:blue_wool');
    assert.equal(traceSnapshot({blocks:[behind]},eye,d),null);
    assert.deepEqual(traceSnapshot({blocks:[behind,ahead]},eye,d),{...ahead,distance:0});
  }
});
test('corner ties advance all axes and do not select edge-only cells',()=>{
  const snapshot={blocks:[block(1,0,0),block(0,0,1),block(2,0,2,'minecraft:blue_wool')]};
  assert.equal(traceSnapshot(snapshot,origin,{x:1,y:0,z:1}).block,'minecraft:blue_wool');
});
test('unequal-component corner ties are numerically robust',()=>{
  const eye={x:.5,y:.5,z:.5};
  assert.equal(traceSnapshot({blocks:[block(1,0,1)]},eye,{x:3,y:0,z:1}),null);
  assert.equal(traceSnapshot({blocks:[block(1,0,1),block(3,0,1,'minecraft:blue_wool')]},eye,{x:3,y:0,z:1}).block,'minecraft:blue_wool');
  // Direction (k,0,1), k odd, crosses the lattice corner (x=(k+1)/2, z=1).
  for (let k=1;k<=21;k+=2) {
    const x=(k+1)/2,d={x:k,y:0,z:1};
    assert.equal(traceSnapshot({blocks:[block(x-1,0,1)]},eye,d),null,`k=${k} a`);
    assert.equal(traceSnapshot({blocks:[block(x,0,0)]},eye,d),null,`k=${k} b`);
  }
});
test('conflicts including air fail closed; identical duplicates are harmless',()=>{
  const gold=block(0,0,2),air=block(0,0,2,'minecraft:air');
  for (const blocks of [[gold,air],[air,gold]]) {
    assert.throws(()=>renderSnapshot({blocks},camera),/conflicting/);
    assert.throws(()=>traceSnapshot({blocks},origin,forward),/conflicting/);
  }
  assert.deepEqual(renderSnapshot({blocks:[gold,gold]},camera),renderSnapshot({blocks:[gold]},camera));
});
test('dimension, cell, ray and aggregate work caps reject before rendering',()=>{
  for (const width of [0,-1,1.5,321,Infinity,NaN])
    assert.throws(()=>renderSnapshot({blocks:[]},{...camera,width}),/dimension/);
  for (const options of [{maxDistance:129},{maxDistance:0},{maxDistance:NaN},{maxSteps:0},{maxSteps:513},{maxSteps:1.1}])
    assert.throws(()=>renderSnapshot({blocks:[]},camera,options),/cap/);
  assert.throws(()=>renderSnapshot({blocks:[]},{...camera,width:320,height:240},{maxSteps:512}),/work/);
  assert.throws(()=>renderSnapshot({blocks:Array(RENDER_LIMITS.cells+1).fill(block(0,0,0))},camera),/cell cap/);
  for (const blocks of [[block(.2,0,0)],[block(0,0,0,'stone')],[null]])
    assert.throws(()=>renderSnapshot({blocks},camera),/voxel/);
  assert.throws(()=>traceSnapshot({blocks:[]},origin,{x:0,y:0,z:0}),/zero/);
  assert.throws(()=>renderSnapshot({},camera),/blocks/);
});
