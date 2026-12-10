// Frozen oracle for the recorded 17x9x17 castle, not a general recognizer.
// Coordinates/materials, never part labels or author prose, determine its grade.
import assert from 'node:assert/strict';
import {validateArtifact} from '../design/index.js';

export function checkCastle(artifact) {
  const a=validateArtifact(artifact);
  assert.deepEqual(a.bounds,{min:{x:0,y:0,z:0},max:{x:16,y:8,z:16}},'castle bounds');
  const map=new Map(a.cells.map(c=>[`${c.x},${c.y},${c.z}`,c.block]));
  const has=(x,y,z)=>map.has(`${x},${y},${z}`);
  assert.ok(Object.keys(a.materials).length>=2,'differentiated castle materials');
  // Continuous enclosing walls, except the explicit three-wide entrance.
  for(let y=0;y<5;y++)for(let n=0;n<=16;n++) {
    assert.ok(has(0,y,n)&&has(16,y,n)&&has(n,y,16),'enclosing walls');
    if(n<7||n>9||y>=3)assert.ok(has(n,y,0),'front wall and entrance lintel');
    else assert.ok(!has(n,y,0),'visible open entrance');
  }
  for(let x=1;x<16;x++)for(let z=1;z<16;z++) {
    if((x<=2||x>=14)&&(z<=2||z>=14))continue;
    for(let y=0;y<5;y++)assert.ok(!has(x,y,z),'open courtyard, not a solid box');
  }
  // Four spatially separated raised towers; isolated floating merlons do not count.
  for(const x of [0,14])for(const z of [0,14]) {
    for(let y=0;y<8;y++)for(let dx=0;dx<3;dx++)for(let dz=0;dz<3;dz++)
      assert.ok(has(x+dx,y,z+dz),'four continuous raised towers');
    for(const [dx,dz] of [[0,0],[2,0],[0,2],[2,2]])
      assert.ok(has(x+dx,8,z+dz),'raised tower battlements');
    assert.ok(!has(x+1,8,z+1),'crenellated tower top');
  }
  return {revision:a.revision,cells:a.cells.length,structural:'pass'};
}
