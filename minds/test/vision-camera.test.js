import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraView,screenRay,turnScreen,projectPoint} from '../vision/camera.js';
import {targetScreen,renderSnapshot} from '../vision/render.js';
const camera={eye:{x:.5,y:1.5,z:0},yaw:0,pitch:0,width:144,height:96,fov:70};
const close=(a,b,tolerance=1e-12)=>assert.ok(Math.abs(a-b)<=tolerance+1e-14,`${a} != ${b}`);
test('Minecraft yaw/pitch convention and virtual turns do not mutate camera',()=>{
  const before=JSON.stringify(camera);
  for (const [yaw,pitch,expected] of [[0,0,[0,0,1]],[90,0,[-1,0,0]],[-90,0,[1,0,0]],[180,0,[0,0,-1]],[0,90,[0,-1,0]],[0,-90,[0,1,0]]]) {
    const ray=screenRay({...camera,yaw,pitch},{x:.5,y:.5});
    ['x','y','z'].forEach((a,i)=>close(ray[a],expected[i]));
  }
  for (const screen of [{x:0,y:0},{x:1,y:1},{x:.27,y:.68},{x:.5,y:.5}]) {
    const ray=screenRay(camera,screen),turned=turnScreen(camera,screen);
    const centre=screenRay(turned,{x:.5,y:.5});
    for (const a of ['x','y','z']) close(ray[a],centre[a]);
  }
  assert.equal(JSON.stringify(camera),before);
});
test('visible gate centres round-trip through quantized pixels and turned centre rays',()=>{
  const blocks=[];
  for (let y=0;y<4;y++) for (const x of [-2,2])
    blocks.push({x,y,z:6,block:x<0?'minecraft:gold_block':'minecraft:blue_wool'});
  for (let x=-1;x<=1;x++) blocks.push({x,y:3,z:6,block:'minecraft:gold_block'});
  const snapshot={blocks},frame=renderSnapshot(snapshot,camera);
  let count=0;
  for (const b of blocks) {
    const point={x:b.x+.5,y:b.y+.5,z:b.z+.5},screen=projectPoint(camera,point);
    assert.ok(screen);
    const pixel={x:(Math.floor(screen.x*camera.width)+.5)/camera.width,
      y:(Math.floor(screen.y*camera.height)+.5)/camera.height};
    close(screen.x,pixel.x,.5/camera.width);
    close(screen.y,pixel.y,.5/camera.height);
    const hit=targetScreen(snapshot,camera,pixel);
    assert.ok(hit);
    for (const a of ['x','y','z']) assert.equal(hit[a],b[a]);
    const turned=turnScreen(camera,pixel),centre=targetScreen(snapshot,turned,{x:.5,y:.5});
    assert.equal(centre.block,b.block);
    for (const a of ['x','y','z']) assert.equal(centre[a],b[a]);
    const i=3*(Math.floor(screen.y*camera.height)*camera.width+Math.floor(screen.x*camera.width));
    assert.ok(frame.rgb.slice(i,i+3).some(n=>n));
    count++;
  }
  assert.equal(count,11);
});
test('projection inverse works at arbitrary yaw/pitch and aspect ratio',()=>{
  for (const yaw of [-170,-90,0,80,179]) for (const pitch of [-70,0,65]) {
    const c={...camera,yaw,pitch,width:93,height:101};
    for (const s of [{x:.1,y:.2},{x:.8,y:.7},{x:.5,y:.5}]) {
      const d=screenRay(c,s),p=Object.fromEntries(['x','y','z'].map(a=>[a,c.eye[a]+7*d[a]]));
      const projected=projectPoint(c,p);
      assert.ok(projected);close(projected.x,s.x);close(projected.y,s.y);
    }
  }
  assert.equal(projectPoint(camera,{x:.5,y:1.5,z:-1}),null);
  assert.equal(projectPoint(camera,{x:100,y:1.5,z:1}),null);
});
test('validation rejects nonfinite and out-of-budget camera/screen inputs',()=>{
  for (const change of [{yaw:NaN},{yaw:Infinity},{pitch:91},{fov:0},{fov:151},{height:241},{eye:{x:NaN,y:0,z:0}}])
    assert.throws(()=>cameraView({...camera,...change}));
  for (const s of [{x:-.1,y:0},{x:0,y:1.1},{x:NaN,y:0},null])
    assert.throws(()=>screenRay(camera,s));
});
