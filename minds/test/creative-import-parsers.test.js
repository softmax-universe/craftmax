import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { parseOBJ } from '../import/parse-obj.js';
import { parseGLB } from '../import/parse-glb.js';
import { decodePNG } from '../import/texture.js';
import { voxelize, nearestBlock } from '../import/voxelize.js';
const bytes=s => Buffer.from(s);
const noRead=async () => { throw new Error('unexpected read'); };
function crc(b) {
  let n=0xffffffff; for (const x of b) { n^=x; for (let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0); }
  return (n^0xffffffff)>>>0;
}
function chunk(tag,data) {
  const b=Buffer.alloc(data.length+12); b.writeUInt32BE(data.length); b.write(tag,4); data.copy(b,8);
  b.writeUInt32BE(crc(b.subarray(4,-4)),b.length-4); return b;
}
function png(width=1,height=1,rgba=[255,0,0,255]) {
  const ihdr=Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height,4); ihdr[8]=8; ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.from([0,...rgba]))),chunk('IEND',Buffer.alloc(0))]);
}
function glb(doc,bin) {
  const j=Buffer.from(JSON.stringify(doc)), json=Buffer.alloc(Math.ceil(j.length/4)*4,32); j.copy(json);
  const binary=Buffer.alloc(Math.ceil(bin.length/4)*4); bin.copy(binary);
  const head=Buffer.alloc(12); head.writeUInt32LE(0x46546c67);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+binary.length,8);
  const jc=Buffer.alloc(8), bc=Buffer.alloc(8);jc.writeUInt32LE(json.length);jc.writeUInt32LE(0x4e4f534a,4);bc.writeUInt32LE(binary.length);bc.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([head,jc,json,bc,binary]);
}
function fixture() {
  const bin=Buffer.alloc(42); [0,0,0,1,0,0,0,1,0].forEach((v,i) => bin.writeFloatLE(v,i*4)); [0,1,2].forEach((v,i) => bin.writeUInt16LE(v,36+i*2));
  const doc={asset:{version:'2.0'},buffers:[{byteLength:42}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'},{bufferView:1,componentType:5123,count:3,type:'SCALAR'}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[0.5,0,1,1]}}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],nodes:[{mesh:0,translation:[2,3,4]}],scenes:[{nodes:[0]}],scene:0};
  return {doc,bin};
}
test('OBJ colours, negative indices, convex quad and y-up',async () => {
  const t=await parseOBJ(bytes('v 0 0 0 1 0 0\nv 1 0 0 0 1 0\nv 1 1 0 0 0 1\nv 0 1 0\nf -4 -3 -2 -1'),noRead);
  assert.equal(t.length,2); assert.deepEqual(t[0].colours,[[255,0,0],[0,255,0],[0,0,255]]);
  assert.deepEqual(t[1].positions[2],[0,1,0]);
});
test('OBJ MTL relative PNG, Kd and bottom-origin UV conversion',async () => {
  const seen=[];
  const resources={'mat/a.mtl':bytes('newmtl red\nKd 0.5 1 1\nmap_Kd tex.png'),'mat/tex.png':png()};
  const t=await parseOBJ(bytes('mtllib mat/a.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nusemtl red\nf 1/1 2/2 3/3'),async n => {seen.push(n);return resources[n];});
  assert.deepEqual(seen,['mat/a.mtl','mat/tex.png']); assert.deepEqual(t[0].colours[0],[128,255,255]);
  assert.deepEqual(t[0].uvs,[[0,1],[1,1],[0,0]]);assert.deepEqual([...t[0].texture.pixels],[255,0,0,255]);
});
test('OBJ rejects malformed/unsupported/unsafe and honors budgets',async () => {
  const base='v 0 0 0\nv 1 0 0\nv 0 1 0\n';
  for (const text of [base+'f 0 2 3',base+'f 1 2 4',base+'f 1/ 2/ 3/',base+'f 1 2 3\nl 1 2',base+'v NaN 0 0', 'mtllib https://x/a.mtl','mtllib ../x.mtl','mtllib data:a'])
    await assert.rejects(parseOBJ(bytes(text),noRead));
  await assert.rejects(parseOBJ(bytes(base+'f 1 2 3\nf 1 2 3'),noRead,{maxTriangles:1}),/triangle/);
  await assert.rejects(parseOBJ(bytes(base+'f 1 2 3'),noRead,{check(){throw new Error('deadline');}}),/deadline/);
});
test('strict bounded PNG decoder',() => {
  assert.deepEqual([...decodePNG(png()).pixels],[255,0,0,255]);
  assert.throws(() => decodePNG(png(2049,1)),/dimensions/);
  const corrupt=png();corrupt[29]^=1;assert.throws(() => decodePNG(corrupt),/CRC/);
  assert.throws(() => decodePNG(png().subarray(0,-1)),/bounds|truncated/);
});
test('GLB indexed positions, transform, linear base colour conversion',async () => {
  const {doc,bin}=fixture(), t=await parseGLB(glb(doc,bin),noRead);
  assert.deepEqual(t[0].positions,[[2,3,4],[3,3,4],[2,4,4]]);assert.equal(t[0].colourSpace,'linear');assert.deepEqual(t[0].colours[0],[0.5,0,1]);
});
test('GLB embedded PNG with UV and normalized COLOR_0',async () => {
  const {doc,bin}=fixture(), uv=Buffer.alloc(24), colours=Buffer.from([255,255,255,0,255,0,0,0,255]);
  [0,0,1,0,0,1].forEach((v,i) => uv.writeFloatLE(v,i*4));const image=png();
  const all=Buffer.concat([bin,Buffer.alloc(2),uv,colours,Buffer.alloc(3),image]);
  doc.buffers[0].byteLength=all.length;
  doc.bufferViews.push({buffer:0,byteOffset:44,byteLength:24},{buffer:0,byteOffset:68,byteLength:9},{buffer:0,byteOffset:80,byteLength:image.length});
  doc.accessors.push({bufferView:2,componentType:5126,count:3,type:'VEC2'},{bufferView:3,componentType:5121,count:3,type:'VEC3',normalized:true});
  Object.assign(doc.meshes[0].primitives[0].attributes,{TEXCOORD_0:2,COLOR_0:3});
  doc.images=[{bufferView:4,mimeType:'image/png'}];doc.textures=[{source:0}];doc.materials[0].pbrMetallicRoughness.baseColorTexture={index:0};
  const [t]=await parseGLB(glb(doc,all),noRead);assert.deepEqual(t.uvs,[[0,0],[1,0],[0,1]]);assert.deepEqual([...t.texture.pixels],[255,0,0,255]);assert.deepEqual(t.colours[1],[0,0,0]);
});
test('GLB interpolates linear vertex colours before sRGB encoding and texture modulation',async () => {
  const {doc,bin}=fixture(), colours=Buffer.alloc(36);
  // Cell centre projects to midpoint of the black/white edge: linear 0.5 -> sRGB 188.
  [0,0,0,1,1,1,0,0,0].forEach((v,i)=>colours.writeFloatLE(v,i*4));
  const all=Buffer.concat([bin,Buffer.alloc(2),colours]);
  doc.buffers[0].byteLength=all.length;
  doc.bufferViews.push({buffer:0,byteOffset:44,byteLength:36});
  doc.accessors.push({bufferView:2,componentType:5126,count:3,type:'VEC3'});
  doc.meshes[0].primitives[0].attributes.COLOR_0=2;
  doc.materials[0].pbrMetallicRoughness.baseColorFactor=[1,1,1,1];
  const [t]=await parseGLB(glb(doc,all),noRead);
  const block=triangle=>voxelize([triangle],{size:[1,1,1]}).artifact.cells[0].block;
  assert.equal(block(t),nearestBlock([188,188,188]).block);
  assert.notEqual(block(t),nearestBlock([127.5,127.5,127.5]).block);
  // The base-colour texel is sRGB: decode it before multiplying in linear space.
  t.uvs=[[0,0],[0,0],[0,0]];t.texture={width:1,height:1,pixels:Uint8Array.from([128,128,128,255])};
  assert.equal(block(t),nearestBlock([92,92,92]).block);
});
test('GLB rejects URI/sparse/bounds/indices/cycles/unsupported',async () => {
  for (const mutate of [d => {d.buffers[0].uri='local.bin';},d => {d.images=[{uri:'data:image/png;base64,AAAA'}];},
    d => {d.accessors[0].sparse={count:1};},d => {d.bufferViews[0].byteLength=35;},d => {d.accessors[1].count=4;},
    d => {d.nodes[0].children=[0];},d => {d.meshes[0].primitives[0].mode=5;},d => {d.extensionsUsed=['KHR_draco_mesh_compression'];},
    d => {d.nodes[0].rotation=[0,0,0,2];},d => {d.meshes[0].primitives[0].attributes.JOINTS_0=0;}]) {
    const {doc,bin}=fixture();mutate(doc);await assert.rejects(parseGLB(glb(doc,bin),noRead));
  }
  const {doc,bin}=fixture();bin.writeUInt16LE(3,36);await assert.rejects(parseGLB(glb(doc,bin),noRead),/vertex index/);
});
test('GLB bounds aggregate decoded attributes despite aliased BIN and POSITION reuse',async () => {
  const count=24576, bin=Buffer.alloc(count*12+6);
  bin.writeFloatLE(1,12);bin.writeFloatLE(1,28);
  [0,1,2].forEach((v,i)=>bin.writeUInt16LE(v,count*12+i*2));
  for (const [semantic,type] of [['TEXCOORD_0','VEC2'],['NORMAL','VEC3'],['COLOR_0','VEC3']]) {
    const {doc}=fixture();
    doc.buffers[0].byteLength=bin.length;
    doc.bufferViews=[{buffer:0,byteLength:count*12},{buffer:0,byteOffset:count*12,byteLength:6}];
    doc.accessors[0].count=count;
    const primitives=[];
    for(let i=0;i<20;i++) {
      doc.accessors.push({bufferView:0,componentType:5126,count,type});
      primitives.push({attributes:{POSITION:0,[semantic]:i+2},indices:1});
    }
    doc.meshes[0].primitives=primitives;
    await assert.rejects(parseGLB(glb(doc,bin),noRead),/decoded attribute limit/,semantic);
    // Cached accessors charge once, not on every primitive or node instance.
    for(const p of primitives)p.attributes[semantic]=2;
    assert.equal((await parseGLB(glb(doc,bin),noRead)).length,20);
  }
});
test('GLB shared mesh can have distinct node instances',async () => {
  const {doc,bin}=fixture();doc.nodes.push({mesh:0,scale:[2,2,2]});doc.scenes[0].nodes.push(1);
  const t=await parseGLB(glb(doc,bin),noRead);assert.equal(t.length,2);assert.deepEqual(t[1].positions[1],[2,0,0]);
});
