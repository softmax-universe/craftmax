// Tiny deterministic voxel toolkit for the reference blueprints. Local frame:
// x,z start at 0 and y starts at 1 (first layer above the scanned ground plane y=0).
// Buildings put their door on the +z (south) face unless mirrored with mirrorZ().
import {key} from '../scan.mjs';
export const union=(...parts)=>[...new Map(parts.flat(Infinity).filter(Boolean).map(c=>[key(c),c])).values()];
export const box=(x,y,z,w,h,d,block)=>Array.from({length:Math.max(0,w*h*d)},(_,i)=>({x:x+i%w,y:y+Math.floor(i/(w*d)),z:z+Math.floor(i/w)%d,block}));
export const walls=(x,y,z,w,h,d,block)=>box(x,y,z,w,h,d,block).filter(c=>c.x===x||c.x===x+w-1||c.z===z||c.z===z+d-1);
export const shift=(cells,dx=0,dy=0,dz=0)=>cells.map(c=>({...c,x:c.x+dx,y:c.y+dy,z:c.z+dz}));
export const carve=(cells,fn)=>cells.filter(c=>!fn(c));
export const setBlock=(cells,fn,block)=>cells.map(c=>fn(c)?{...c,block}:c);
const dist=(c,cx,cz)=>Math.hypot(c.x-cx,c.z-cz);
export const disc=(cx,cz,r,y,block,h=1)=>box(cx-r,y,cz-r,2*r+1,h,2*r+1,block).filter(c=>dist(c,cx,cz)<=r+0.5);
export const ring=(cx,cz,r,y,block,h=1)=>box(cx-r,y,cz-r,2*r+1,h,2*r+1,block).filter(c=>dist(c,cx,cz)<=r+0.5&&dist(c,cx,cz)>r-0.5);
export const extent=cells=>{
  const r={minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,minZ:Infinity,maxZ:-Infinity};
  for(const c of cells){r.minX=Math.min(r.minX,c.x);r.maxX=Math.max(r.maxX,c.x);r.minY=Math.min(r.minY,c.y);r.maxY=Math.max(r.maxY,c.y);r.minZ=Math.min(r.minZ,c.z);r.maxZ=Math.max(r.maxZ,c.z);}
  return r;
};
export const dimsOf=cells=>{const e=extent(cells);return {x:e.maxX-e.minX+1,y:e.maxY-e.minY+1,z:e.maxZ-e.minZ+1};};
export const rectOf=cells=>{const e=extent(cells);return {x:e.minX,z:e.minZ,w:e.maxX-e.minX+1,d:e.maxZ-e.minZ+1};};
// Flip a build front-to-back so its door faces -z; origin stays at 0.
export const mirrorZ=cells=>{const e=extent(cells);return cells.map(c=>({...c,z:e.maxZ-(c.z-e.minZ)}));};
export const normalize=cells=>{const e=extent(cells);return shift(cells,-e.minX,0,-e.minZ);};
// Walled building: door on the south wall, gable (or truncated) roof stepping in along x.
export function house({w,d,h,wall,roof,roofMax=99,door={x:Math.floor(w/2),w:1,h:2},windowsFront=[],windowsSide=[],wy=2,glass='minecraft:glass',post=null}) {
  let cells=walls(0,1,0,w,h,d,wall);
  if(post)cells=union(cells,...[[0,0],[w-1,0],[0,d-1],[w-1,d-1]].map(([x,z])=>box(x,1,z,1,h,1,post)));
  for(const x of windowsFront)cells=setBlock(cells,c=>c.z===d-1&&c.x===x&&c.y===wy,glass);
  for(const z of windowsSide)cells=setBlock(cells,c=>(c.x===0||c.x===w-1)&&c.z===z&&c.y===wy,glass);
  cells=carve(cells,c=>c.z===d-1&&c.x>=door.x&&c.x<door.x+door.w&&c.y<=door.h);
  const layers=[];
  for(let i=0;i<roofMax&&w-2*i>0;i++)layers.push(box(i,h+1+i,0,w-2*i,1,d,roof));
  return union(cells,...layers);
}
