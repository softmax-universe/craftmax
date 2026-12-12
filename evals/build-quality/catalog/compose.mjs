// Composition helper: named sub-components placed on a lot, joined by carpet paths and a plaza.
import {union,box,shift,extent,rectOf,normalize} from './voxel.mjs';
export const PATH='minecraft:gray_carpet',PLAZA='minecraft:light_gray_carpet';
// components: [{name,cells,at:{x,z},entrance?,onPlaza?}], paths:[{x,z,w,d}], plaza:{x,z,w,d}|null
export function compose({components,paths=[],plaza=null}) {
  const placed=components.map(c=>{const n=normalize(c.cells),cells=shift(n,c.at.x,0,c.at.z);return {...c,cells,footprint:rectOf(cells)};});
  const pave=(r,block)=>box(r.x,1,r.z,r.w,1,r.d,block);
  const ground=[...(plaza?pave(plaza,PLAZA):[]),...paths.flatMap(p=>pave(p,PATH))];
  const cells=union(ground,...placed.map(p=>p.cells));
  const o={x:extent(cells).minX,z:extent(cells).minZ},mv=r=>r&&{...r,x:r.x-o.x,z:r.z-o.z};
  // Everything returned is in the normalized frame (min x/z = 0), matching the voxel cells.
  return {cells:normalize(cells),placed:placed.map(p=>({...p,cells:undefined,footprint:mv(p.footprint)})),paths:paths.map(mv),plaza:mv(plaza)};
}
