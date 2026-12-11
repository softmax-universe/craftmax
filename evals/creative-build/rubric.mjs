// Frozen CB-7 v1 coordinate/colour oracle. No part labels or completion prose.
import assert from 'node:assert/strict';
export const RUBRIC='cb7-cow-castle-tree-v1';
export function gradeGeometry(id,cells){
 const m=new Map(cells.map(c=>[`${c.x},${c.y},${c.z}`,c.block]));
 const at=(x,y,z)=>m.get(`${x},${y},${z}`),has=(x,y,z)=>!!at(x,y,z);
 const features=[];
 const check=(name,value)=>{assert.ok(value,`${id}: ${name}`);features.push(name);};
 if(id==='cow'){
  check('four separated legs',[[0,0],[0,2],[4,0],[4,2]].every(([x,z])=>has(x,0,z)&&has(x,1,z))&&
   !has(1,0,0)&&!has(0,0,1)&&!has(3,1,2));
  check('horizontal torso',[0,1,2,3,4].every(x=>has(x,2,1)&&has(x,3,1)));
  check('distinct raised head and muzzle',has(5,4,1)&&has(6,4,1)&&has(7,2,1)&&!has(4,4,1));
  check('contrasting flank and eyes',at(2,3,0)==='minecraft:black_wool'&&at(1,3,0)==='minecraft:white_wool'&&at(6,4,0)==='minecraft:black_wool');
 }else if(id==='castle'){
  check('enclosing walls',[0,1,2].every(y=>Array.from({length:7},(_,n)=>has(0,y,n)&&has(6,y,n)&&has(n,y,6)).every(Boolean)));
  check('open entrance and courtyard',!has(3,0,0)&&!has(3,1,0)&&has(3,2,0)&&!has(3,0,3)&&!has(3,2,3));
  check('four raised continuous towers',[[0,0],[0,5],[5,0],[5,5]].every(([x,z])=>[0,1,2,3,4].every(y=>has(x,y,z))));
 }else if(id==='tree'){
  check('continuous trunk',[0,1,2,3,4].every(y=>at(3,y,3)==='minecraft:oak_planks'));
  check('branching silhouette',at(1,3,3)==='minecraft:oak_planks'&&at(5,4,3)==='minecraft:oak_planks'&&!has(0,1,2)&&!has(6,1,2));
  check('wide differentiated canopy',at(0,5,2)==='minecraft:green_wool'&&at(6,6,2)==='minecraft:lime_wool'&&at(3,7,3)==='minecraft:green_wool');
 }else throw Error('unknown CB-7 case');
 return {rubric:RUBRIC,features,pass:true};
}
export function assertConservation(before,after,placed){
 const items=new Set([...Object.keys(before),...Object.keys(after),...Object.keys(placed)]);
 for(const item of items)assert.equal((after[item]??0)+(placed[item]??0),before[item]??0,`survival conservation ${item}`);
}
export function assertWorld(before,after,placements){
 const expected=new Map(placements.map(c=>[`${c.x},${c.y},${c.z}`,c.block]));
 assert.equal(after.length,before.length,'whole plot coverage');
 for(let i=0;i<before.length;i++){
  const a=before[i],b=after[i];assert.deepEqual([b.x,b.y,b.z],[a.x,a.y,a.z]);
  assert.equal(b.block,expected.get(`${a.x},${a.y},${a.z}`)??a.block,`world cell ${a.x},${a.y},${a.z}`);
 }
 for(const p of placements)assert.ok(after.some(c=>c.x===p.x&&c.y===p.y&&c.z===p.z&&c.block===p.block),'approved cell scanned');
}
