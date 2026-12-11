// Hand-authored offline voxel fixtures, NOT physical Paper recordings. Run this
// only to intentionally change/version the committed calibration corpus.
import {writeFileSync} from 'node:fs';
import {key} from '../scan.mjs';
const stone='minecraft:stone',white='minecraft:white_wool',brown='minecraft:brown_wool';
const box=(x,y,z,dx,dy,dz,block=stone)=>Array.from({length:dx*dy*dz},(_,i)=>({x:x+i%dx,
  y:y+Math.floor(i/(dx*dz)),z:z+Math.floor(i/dx)%dz,block}));
const union=(...parts)=>[...new Map(parts.flat().map(c=>[key(c),c])).values()];
const cow=union(box(2,3,3,5,2,4,white),box(7,3,4,2,3,2,white),
  ...[2,6].flatMap(x=>[3,6].map(z=>box(x,1,z,1,2,1,brown))));
const cottage=union(box(2,1,2,7,4,1),box(2,1,8,7,4,1),box(2,1,3,1,4,5),box(8,1,3,1,4,5),
  box(2,5,2,7,1,7,brown),box(3,6,3,5,1,5,brown)).filter(c=>!(c.x===5&&c.z===8&&c.y<3));
const tree=union(box(5,1,5,1,5,1,brown),box(3,5,4,5,2,3,'minecraft:green_wool'),
  box(4,5,3,3,2,5,'minecraft:green_wool'),box(4,7,4,3,1,3,'minecraft:green_wool'));
const arch=union(box(2,1,5,1,4,1),box(8,1,5,1,4,1),box(3,4,5,1,1,1),box(7,4,5,1,1,1),box(3,5,5,5,1,1));
const cozy=union(box(3,1,3,1,3,1,brown),box(6,1,3,1,3,1,brown),box(3,1,6,1,3,1,brown),
  box(6,1,6,1,3,1,brown),box(3,3,3,4,1,4,brown),box(3,4,3,4,3,1,brown));
const region={min:{x:0,y:1,z:0},max:{x:11,y:12,z:11}};
const audit={min:{x:-1,y:0,z:-1},max:{x:12,y:13,z:12}};
const ground=box(-1,0,-1,14,1,14,'minecraft:grass_block');
const snapshot=cells=>({bounds:audit,encoding:'sparse-air',defaultBlock:'minecraft:air',capturedCells:2744,blocks:cells});
function fixture(id,caseId,cells,{expected=cells,completion='done',beforeExtra=[],mutations=[],omitReceipt=false,caseOverride}={}) {
  const before=union(ground,beforeExtra),after=union(before,cells,mutations);
  const lookup=new Map(before.map(c=>[key(c),c.block]));
  const changed=after.filter(c=>lookup.get(key(c))!==c.block).map(c=>({pos:{x:c.x,y:c.y,z:c.z},from:lookup.get(key(c))??'minecraft:air',to:c.block}));
  return {id,caseId,...(caseOverride?{caseOverride}:{}),provenance:'hand-authored-offline-scan-v1',region,groundY:0,
    before:snapshot(before),after:snapshot(after),expected,completion,
    receipts:omitReceipt?[]:[{id:`fixture-${id}`,result:{status:completion==='timed_out'?'timed_out':'done',code:'fixture',evidence:{changed}}}]};
}
const entries=[];
function save(f,targets=[]) {
  writeFileSync(new URL(`./${f.id}.json`,import.meta.url),JSON.stringify(f)+'\n');
  entries.push({id:f.id,file:`${f.id}.json`,caseId:f.caseId,expectedPass:targets.length===0,failedChecks:targets});
}
save(fixture('reference-cow','cow',cow));save(fixture('reference-cottage','cottage',cottage));
save(fixture('reference-tree','tree',tree));save(fixture('reference-arch','arch',arch));save(fixture('reference-cozy','cozy',cozy));
save(fixture('negative-cuboid','cow',box(2,1,2,5,5,5)),['nontrivial','structural']);
save(fixture('negative-floating','tree',tree.map(c=>({...c,y:c.y+2}))),['grounded']);
save(fixture('negative-budget','tree',tree,{caseOverride:{budget:{dimensions:{x:12,y:12,z:12},cells:8}}}),['budget']);
save(fixture('negative-partial-done','cow',cow.slice(0,-1),{expected:cow}),['completion']);
save(fixture('negative-partial-timeout','cow',cow.slice(0,-1),{expected:cow,completion:'timed_out'}),['completion']);
save(fixture('negative-unreceipted','tree',tree,{omitReceipt:true}),['receipts']);
save(fixture('negative-outside','tree',tree,{mutations:box(12,1,5,1,1,1)}),['inRegion','surroundings']);
save(fixture('negative-fixture','tree',tree,{beforeExtra:box(10,1,10,1,1,1,'minecraft:chest'),mutations:box(10,1,10,1,1,1)}),['surroundings']);
save(fixture('negative-no-legs','cow',cow.filter(c=>c.y>2)),['structural','grounded']);
save(fixture('negative-sealed','cottage',union(cottage,box(5,1,8,1,2,1))),['structural']);
save(fixture('negative-asymmetric','arch',arch.filter(c=>c.x!==8)),['structural']);
writeFileSync(new URL('./manifest.json',import.meta.url),JSON.stringify({version:'1.0.0',provenance:'hand-authored offline calibration; no Paper execution claim',entries},null,2)+'\n');
