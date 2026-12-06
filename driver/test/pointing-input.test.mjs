import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pointingInput} from '../../evals/instructions/pointing-input.mjs';

const sample=()=>JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.heard.region.json',import.meta.url))).message;
test('instruction eval reads owner, pointed block and inclusive region from the wire, without aliases',()=>{
  const event=sample(),input=pointingInput(event);
  assert.deepEqual(input,{owner_pos:{x:0,y:78,z:0},looking_at:{x:2,y:78,z:0,block:'minecraft:dirt'},region:{min:{x:0,y:78,z:0},max:{x:4,y:78,z:4}}});
  input.region.max.x=99; assert.equal(event.params.data.region.max.x,4);
});
test('unresolved place is null; click does not invent a selection or job',()=>{
  const e=sample();e.method='mc.clicked';delete e.params.data.region;e.params.data.looking_at=null;
  assert.deepEqual(pointingInput(e),{owner_pos:e.params.data.owner_pos,looking_at:null,region:null});
});
test('place-input consumer refuses missing fields, unrelated events and impossible boxes',()=>{
  const e=sample();delete e.params.data.owner_pos;assert.throws(()=>pointingInput(e),/missing/);
  assert.throws(()=>pointingInput({method:'mc.state'}),/not an owner/);
  for(const x of [-1,96,1.5]) {const e=sample();e.params.data.region.max.x=x;assert.throws(()=>pointingInput(e),/invalid region/);}
});
