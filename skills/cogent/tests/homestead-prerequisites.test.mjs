import test from 'node:test';
import assert from 'node:assert/strict';
import { Homestead } from './homestead-fixture.mjs';
import { skillAvailability } from '../capabilities.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';

test('empty farmland needs a carried hoe before sow dispatch',()=>{
  const w=new Homestead().block(1,63,0,'farmland').block(1,64,0,'air');
  w.items={'minecraft:wheat_seeds':1};
  assert.match(w.run('farm-and-replant').failed,/missing_materials/);
  assert.equal(w.calls.some(a=>a.kind==='till_sow'),false);
});
test('tree arrival at tolerance edge cannot begin a partially reachable fell',()=>{
  const w=new Homestead().block(2,63,0,'dirt').block(2,64,0,'oak_log').block(2,65,0,'oak_log').block(2,66,0,'oak_log').block(2,67,0,'oak_log').block(3,67,0,'oak_leaves');
  w.after=a=>{if(a.kind==='goto')w.pos={x:2,y:63,z:0};};
  assert.match(w.run('fell-and-replant').failed,/out_of_reach/);
  assert.equal(w.calls.some(a=>a.kind==='dig'),false);
});
for(const op of ['mc.dig','mc.place']) test(`felling discovery validates actual ${op} payload`,()=>{
  const io=new SurvivalAide(),a=io.reg.apps[0].actuators.find(a=>a.name===fullConfig.operations[op]);
  a.args={type:'object',properties:{args:{type:'object',properties:op==='mc.dig'?{expectedBlock:{const:'minecraft:stone'}}:{block:{const:'minecraft:stone'}}}}};
  assert.equal(skillAvailability('fell-and-replant',{registry:io.reg,config:fullConfig}).supported,false);
});
