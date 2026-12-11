import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {defaultClaim} from '../conformance/claim-fixture.mjs';

const source=await readFile(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperBodies.java',import.meta.url),'utf8');

test('default physical claim scenes pin configured radius and both adapter bounds',()=>{
  assert.deepEqual(defaultClaim(source,'claim-radius: 8\nenforce-claims: true\n'),{
    min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7},
  });
  for(const config of ['','claim-radius: 16\n','claim-radius: 64\n'])
    assert.throws(()=>defaultClaim(source,config),/claim-radius 8/);
  for(const [before,after] of [
    ['new RegionSelection.Point(x-r,','new RegionSelection.Point(x-r-1,'],
    ['new RegionSelection.Point(x+r-1,','new RegionSelection.Point(x+r,'],
    ['l.getBlockX()<x+r','l.getBlockX()<=x+r'],
    ['l.getBlockZ()>=z-r','l.getBlockZ()>z-r'],
    ['Math.max(8, Math.min(WORLD_RADIUS,','Math.max(16, Math.min(WORLD_RADIUS,'],
  ]) {
    assert.ok(source.includes(before),`mutation must apply: ${before}`);
    assert.throws(()=>defaultClaim(source.replace(before,after),'claim-radius: 8\n'),before);
  }
});
