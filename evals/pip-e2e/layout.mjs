// Admission proves the capture's bounded encoding and the claimed block delta.
import { cells, blockDiff } from './evidence.mjs';
export function decodeSnapshot(value) {
  const expected=cells(value.bounds), positions=new Set(expected.map(p=>`${p.x},${p.y},${p.z}`));
  const map=new Map();
  for(const b of value.blocks){
    const key=`${b.x},${b.y},${b.z}`;
    if(!positions.has(key)||map.has(key)||typeof b.block!=='string')throw Error('Voxel outside bounds or duplicate');
    map.set(key,b);
  }
  if(value.encoding!==undefined){
    if(value.encoding!=='sparse-air'||value.defaultBlock!=='minecraft:air'||value.capturedCells!==expected.length)throw Error('Invalid sparse capture contract');
    return {bounds:value.bounds,blocks:expected.map(p=>map.get(`${p.x},${p.y},${p.z}`)??{...p,block:'minecraft:air'})};
  }
  if(map.size!==expected.length)throw Error('Incomplete full voxel capture');
  return value;
}
export function validateLayout(scenario) {
  const before=decodeSnapshot(scenario.before),after=decodeSnapshot(scenario.after);
  const expected=blockDiff(before,after);
  const normalize=d=>JSON.stringify([d.x,d.y,d.z,d.before,d.after,d.beforeProperties??{},d.afterProperties??{}]);
  const a=expected.map(normalize).sort(),b=scenario.diff.map(normalize).sort();
  if(JSON.stringify(a)!==JSON.stringify(b))throw Error('Diff does not match captured voxels');
}
