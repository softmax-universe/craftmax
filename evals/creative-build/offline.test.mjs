import test from 'node:test';
import assert from 'node:assert/strict';
import {CASES,artifactFor,requestFor} from './cases.mjs';
import {gradeGeometry,assertWorld,assertConservation} from './rubric.mjs';
import {recordedVisual,visualInput,visualKey} from './visual.mjs';
import {critiqueDesign,recordedCritiquePort} from '../../minds/design/critique.js';
import {createArtifact} from '../../minds/design/index.js';
for(const id of CASES)test(`CB-7 frozen ${id}: recorded critique, four image bindings and independent features`,async()=>{
 const a=artifactFor(id),request=requestFor(id);
 gradeGeometry(id,a.cells);
 const d=await critiqueDesign({artifact:a,request,port:recordedCritiquePort(new URL('./recordings/',import.meta.url))});
 assert.equal(d.reason,'reviewed');assert.equal(d.buildReady,false);
 const v=recordedVisual(request,d.artifact.cells);assert.equal(v.judgment.pass,true);assert.equal(v.judgment.recognized,id);
 assert.deepEqual(v.frames.map(f=>f.azimuth),[0,90,180,270]);
 const changed=structuredClone(v.binding);changed.views[0].sha256='0'.repeat(64);
 assert.notEqual(visualKey(changed),visualKey(v.binding));
 assert.throws(()=>recordedVisual(request+'!',a.cells),/missing exact/);
 assert.throws(()=>recordedVisual(request,a.cells.slice(1)),/missing exact/);
 // Missing parts cannot be overridden even by a deliberately canned approval.
 const bad=a.cells.filter(c=>id==='cow'?c.y>0:id==='castle'?!(c.x<2&&c.z<2):c.y<5);
 assert.throws(()=>gradeGeometry(id,bad));
 const box=[];for(let y=0;y<5;y++)for(let x=0;x<8;x++)for(let z=0;z<7;z++)box.push({x,y,z,block:'minecraft:white_wool'});
 assert.throws(()=>gradeGeometry(id,box));
 assert.throws(()=>recordedVisual(request,box),/missing exact/);
 if(id==='cow')assert.throws(()=>gradeGeometry(id,a.cells.map(c=>({...c,block:'minecraft:white_wool'}))));
 // Renderer commits actual PNG bytes; changing one byte changes the frozen key.
 const b=visualInput(request,createArtifact(a.cells.map(({x,y,z,block})=>({x,y,z,block}))).cells);
 assert.deepEqual(b.binding,v.binding);
});
test('CB-7 world equality and retained-source-extra-item negative controls',()=>{
 const before=[{x:0,y:0,z:0,block:'minecraft:air'},{x:1,y:0,z:0,block:'minecraft:air'}];
 const p=[{x:0,y:0,z:0,block:'minecraft:stone'}],after=[p[0],before[1]];
 assertWorld(before,after,p);
 assert.throws(()=>assertWorld(before,[p[0],{...before[1],block:'minecraft:stone'}],p));
 assert.throws(()=>assertWorld(before,before,p));
 assertConservation({'minecraft:stone':2},{'minecraft:stone':1},{'minecraft:stone':1});
 assert.throws(()=>assertConservation({'minecraft:stone':2},{'minecraft:stone':2},{'minecraft:stone':1}),/survival conservation/);
});
