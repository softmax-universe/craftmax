// Owned disposable qualification; no model or synthetic adapter responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until} from './fixture.mjs';
test('Fabric clears a 12x22 spruce roof in three legal batches', {timeout:240000}, async t=>{
 const f=await fixture(t);
 await f.r.run('fill 0 84 0 11 84 21 spruce_planks');
 await until(()=>f.o.blockAt(0,84,0)==='spruce_planks');
 let completed=0;
 for(let x=0;x<12;x+=4){
  const response=await f.c.act('mc.clear_area',f.body,{x,y:84,z:0,x2:x+3,y2:84,z2:21,floor_y:77},{deadline_s:60});
  const r=response.result;
  assert.ok(r,JSON.stringify(response));
  console.log(JSON.stringify({batch:x,result:r}));
  assert.equal(r.status,'done');assert.equal(r.code,'area_cleared');
  assert.equal(r.evidence.completed,88);completed+=r.evidence.completed;
 }
 assert.equal(completed,264);
 for(let x=0;x<12;x++)for(let z=0;z<22;z++){
  assert.match(await f.r.run(`execute if block ${x} 84 ${z} air`),/Test passed/);
 }
 await until(()=>Array.from({length:12},(_,x)=>Array.from({length:22},(_,z)=>f.o.blockAt(x,84,z)==='air')).flat().every(Boolean));
 assert.match(await f.r.run('execute if block 0 77 0 stone'),/Test passed/);
 assert.deepEqual(f.c.violations,[]);
});
