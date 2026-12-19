import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {defaultClaim} from '../conformance/claim-fixture.mjs';

const paper='../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/';
const source=await readFile(new URL(paper+'HelperBodies.java',import.meta.url),'utf8');
const claims=await readFile(new URL(paper+'BodyClaims.java',import.meta.url),'utf8');

test('default physical claim scenes pin configured radius and both adapter bounds',()=>{
  assert.deepEqual(defaultClaim(source,'claim-radius: 8\nenforce-claims: true\n',claims),{
    min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7},
  });
  for(const config of ['','claim-radius: 16\n','claim-radius: 64\n'])
    assert.throws(()=>defaultClaim(source,config,claims),/claim-radius 8/);
  for(const [file,before,after] of [
    ['claims','new RegionSelection.Point(x-r,','new RegionSelection.Point(x-r-1,'],
    ['claims','new RegionSelection.Point(x+r-1,','new RegionSelection.Point(x+r,'],
    ['claims','l.getBlockX() <= box.max().x()','l.getBlockX() < box.max().x()'],
    ['claims','l.getBlockZ() >= box.min().z()','l.getBlockZ() > box.min().z()'],
    ['source','Math.max(8, Math.min(WORLD_RADIUS,','Math.max(16, Math.min(WORLD_RADIUS,'],
    ['source','BodyClaims.box(entity, index, owner, claimRadius())','BodyClaims.box(entity, index, owner, claimRadius()+1)'],
    ['source','BodyClaims.contains(entity, index, owner, claimRadius(),','BodyClaims.contains(entity, index, owner, claimRadius()+1,'],
  ]) {
    const original=file==='claims'?claims:source;
    assert.ok(original.includes(before),`mutation must apply: ${before}`);
    assert.throws(()=>defaultClaim(file==='source'?source.replace(before,after):source,
      'claim-radius: 8\n',file==='claims'?claims.replace(before,after):claims),before);
  }
});
