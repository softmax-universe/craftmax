// Frozen geometric rubric for six recorded examples; no model or completion prose.
// These checks qualify these fixtures, not arbitrary live-model recognizability.
import assert from 'node:assert/strict';
import {validateArtifact} from '../../minds/design/index.js';
export const FIGURES=Object.freeze(['cow','pig','castle-tower','tree','dragon','chair']);
const pos=p=>`${p.x},${p.y},${p.z}`;
function components(cells) {
  const remaining=new Set(cells.map(c=>`${c.x},${c.z}`)),groups=[];
  while(remaining.size) {
    const queue=[remaining.values().next().value],group=[];remaining.delete(queue[0]);
    for(let at=0;at<queue.length;at++) {
      const k=queue[at],[x,z]=k.split(',').map(Number);group.push([x,z]);
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const n=`${x+dx},${z+dz}`;if(remaining.delete(n))queue.push(n);
      }
    }
    groups.push(group);
  }
  return groups;
}
export function checkFigure(name,artifact) {
  assert.ok(FIGURES.includes(name),'known figure');
  const a=validateArtifact(artifact),cells=a.cells,map=new Map(cells.map(c=>[pos(c),c]));
  const has=(x,y,z)=>map.has(`${x},${y},${z}`),at=(x,y,z)=>map.get(`${x},${y},${z}`);
  assert.equal(a.bounds.min.y,0,'ground plane');
  assert.ok(Object.keys(a.materials).length>= (name==='chair'?1:2),'differentiated materials');
  if(['cow','pig','dragon','chair'].includes(name)) {
    const feet=components(cells.filter(c=>c.y===0));assert.equal(feet.length,4,'four separated ground contacts');
    for(const foot of feet)assert.ok(foot.every(([x,z])=>has(x,1,z)&&has(x,2,z)),'legs extend vertically');
    assert.ok(!has(3,1,2),'open air below seat/body, not a filled box');
  }
  if(name==='cow'||name==='pig') {
    const body=cells.filter(c=>c.part==='body');assert.ok(body.length>=150,'substantial torso');
    const extent=axis=>Math.max(...body.map(c=>c[axis]))-Math.min(...body.map(c=>c[axis]))+1;
    assert.ok(extent('x')>extent('y'),'horizontal body longer than tall');
    for(let x=0;x<10;x++)assert.ok(has(x,3,2),'body spans all legs');
    assert.ok(has(12,8,2)&&has(13,5,2),'distinct raised head and muzzle at one end');
    assert.ok(!has(-1,8,2),'head not duplicated at other end');
    assert.ok(has(11,7,0)&&has(11,7,5),'two visible eyes');
    assert.notEqual(at(11,7,0).block,at(5,3,2).block,'contrasting eyes');
    if(name==='cow') {
      assert.notEqual(at(3,4,0).block,at(5,3,2).block,'contrasting flank markings');
      assert.ok(has(10,9,1)&&has(10,9,4),'paired horns');
    }
  } else if(name==='castle-tower') {
    assert.ok(a.dimensions.y>a.dimensions.x,'vertical tower');
    assert.ok(!has(0,5,0)&&has(0,0,0),'hollow chamber above floor');
    for(const [x,z] of [[-5,0],[5,0],[0,-5],[0,5]])assert.ok(has(x,5,z),'surrounding wall');
    assert.ok(cells.filter(c=>c.y===13).length>=8,'raised battlements');
    assert.ok(!has(1,13,1),'battlements not a solid box');
  } else if(name==='tree') {
    for(let y=0;y<=8;y++)assert.ok(has(0,y,0),'continuous trunk');
    assert.ok(has(-3,8,0)&&has(3,10,1),'lateral branches');
    const crown=cells.filter(c=>c.y>=10&&c.block!=='minecraft:oak_planks');
    assert.ok(crown.length>200&&crown.some(c=>c.x<=-5)&&crown.some(c=>c.x>=5),'wide differentiated canopy');
    assert.ok(!has(-5,2,0)&&!has(5,2,0),'open silhouette below canopy');
  } else if(name==='dragon') {
    assert.ok(has(4,7,-7)&&has(4,7,13),'paired outstretched wings');
    assert.ok(has(-8,7,3)&&has(16,10,2),'long tail and snout at opposite ends');
    assert.ok(has(10,9,2)&&has(13,12,0),'raised neck/head/eye');
  } else if(name==='chair') {
    for(let x=0;x<5;x++)for(let z=0;z<5;z++)assert.ok(has(x,4,z),'solid seat');
    assert.ok(has(0,10,4)&&has(4,10,4)&&has(2,8,4),'raised back and slat');
    assert.ok(!has(2,8,0),'back only at rear');
  }
  return {name,cells:cells.length,revision:a.revision,structural:'pass'};
}
