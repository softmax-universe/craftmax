// Original analytic fixtures dedicated to the public domain under CC0-1.0.
// Explicit maintenance command, never invoked by tests.
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {encodePNG} from '../../minds/design/png.js';
const root=new URL('./fixtures/',import.meta.url);await mkdir(root,{recursive:true});
const vertices=[],faces=[];
function box(x,y,z,w,h,d,rgb) {
  const n=vertices.length;
  for(const p of [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]])vertices.push([x+p[0]*w,y+p[1]*h,z+p[2]*d,...rgb]);
  for(const f of [[0,3,2,1],[4,5,6,7],[0,1,5,4],[3,7,6,2],[0,4,7,3],[1,2,6,5]])faces.push(f.map(i=>i+n+1));
}
// A raised seat and four separated legs, not a filled cuboid.
box(0,4,0,6,1,6,[.6,.3,.1]);
for(const x of [0,5])for(const z of [0,5])box(x,0,z,1,4,1,[.9,.7,.3]);
await writeFile(new URL('stool.obj',root),'# CC0-1.0 original analytic stool\n'+vertices.map(v=>'v '+v.join(' ')).join('\n')+'\n'+faces.map(f=>'f '+f.join(' ')).join('\n')+'\n');
// Closed cube with embedded two-colour PNG, indexed GLB geometry and UVs.
const p=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const indices=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[3,7,6,2],[0,4,7,3],[1,2,6,5]].flatMap(([a,b,c,d])=>[a,b,c,a,c,d]);
const pos=Buffer.alloc(p.length*12);p.flat().forEach((v,i)=>pos.writeFloatLE(v,i*4));
const uv=Buffer.alloc(p.length*8);p.flatMap(v=>[v[0]*.8+.1,v[1]*.8+.1]).forEach((v,i)=>uv.writeFloatLE(v,i*4));
const ind=Buffer.from(indices),pad=b=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4)]);
const png=Buffer.from(encodePNG(2,1,Uint8Array.from([240,20,20,255,20,20,240,255])));
const bin=Buffer.concat([pos,uv,pad(ind),pad(png)]);
const obj={asset:{version:'2.0',copyright:'CC0-1.0 original analytic cube'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1},indices:2,material:0}]}],materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],textures:[{source:0}],images:[{bufferView:3,mimeType:'image/png'}],buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:pos.length},{buffer:0,byteOffset:pos.length,byteLength:uv.length},{buffer:0,byteOffset:pos.length+uv.length,byteLength:ind.length},{buffer:0,byteOffset:pos.length+uv.length+pad(ind).length,byteLength:png.length}],accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3'},{bufferView:1,componentType:5126,count:8,type:'VEC2'},{bufferView:2,componentType:5121,count:indices.length,type:'SCALAR'}]};
let json=Buffer.from(JSON.stringify(obj));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
const h=Buffer.alloc(20);h.writeUInt32LE(0x46546c67);h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+bin.length,8);h.writeUInt32LE(json.length,12);h.writeUInt32LE(0x4e4f534a,16);
const bh=Buffer.alloc(8);bh.writeUInt32LE(bin.length);bh.writeUInt32LE(0x004e4942,4);
await writeFile(new URL('painted-cube.glb',root),Buffer.concat([h,json,bh,bin]));
console.log('Wrote original CC0 fixture meshes in',fileURLToPath(root));
