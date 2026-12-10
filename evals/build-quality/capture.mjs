import {createHash} from 'node:crypto';
import {createArtifact} from '../../minds/design/index.js';
import {renderVoxelView} from '../../minds/design/render.js';
import {encodePNG} from '../../minds/design/png.js';
import {scanToGrid,inside,air,digest,bounds,axes} from './scan.mjs';
export const VIEWS=Object.freeze([
  {id:'ISO SE',view:'iso',rotation:0},{id:'ISO NE',view:'iso',rotation:1},
  {id:'ISO NW',view:'iso',rotation:2},{id:'ISO SW',view:'iso',rotation:3},
  {id:'FRONT SOUTH',view:'front',rotation:0},{id:'SIDE EAST',view:'front',rotation:1},
  {id:'BACK NORTH',view:'front',rotation:2},{id:'TOP',view:'top',rotation:0}
].map(Object.freeze));
const hash=bytes=>`sha256:${createHash('sha256').update(bytes).digest('hex')}`;
export function captureScan(scan,region) {
  region=bounds(region);
  const grid=scanToGrid(scan);
  if(axes.some(a=>region.min[a]<grid.bounds.min[a]||region.max[a]>grid.bounds.max[a]))throw new TypeError('region outside complete scan');
  const cells=grid.cells.filter(c=>inside(c,region)&&!air(c.block));
  // Translation only: no planned cell, part label, request or completion prose
  // enters an image. Properties remain in the scan identity, not fake textures.
  const artifact=cells.length?createArtifact(cells.map(c=>({x:c.x-region.min.x,y:c.y-region.min.y,
    z:c.z-region.min.z,block:c.block}))):null;
  const frames=VIEWS.map(camera=>({...camera,...renderVoxelView(artifact,{...camera,label:`WORLD SCAN / ${camera.id}`})}));
  const tile=768,width=tile*4,height=tile*2,rgba=new Uint8Array(width*height*4);
  // Fixed opaque background; alpha-composite CB-1's deterministic solid voxels.
  for(let i=0;i<rgba.length;i+=4)rgba.set([245,247,250,255],i);
  frames.forEach((f,i)=>{
    const left=(i%4)*tile,top=Math.floor(i/4)*tile;
    for(let y=0;y<tile;y++)for(let x=0;x<tile;x++) {
      const from=4*(y*tile+x);if(f.rgba[from+3])rgba.set(f.rgba.subarray(from,from+4),4*((top+y)*width+left+x));
    }
  });
  const png=encodePNG(width,height,rgba),renderVersion='cb1-bq-eight-v1';
  return {scanDigest:grid.digest,renderVersion,cacheKey:digest({scanDigest:grid.digest,region,renderVersion}),
    imageDigest:hash(png),width,height,png,views:frames.map(({rgba,png,...f})=>({...f,imageDigest:hash(png)}))};
}
