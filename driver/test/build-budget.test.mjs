import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertBuildRoofBudget,BUILD_ROOF_BUDGET} from '../conformance/build-budget.mjs';
const valid=()=>({placed:200,placements:Array.from({length:200},(_,x)=>({x,y:81,z:0})),results:Array.from({length:837},()=>({status:'done'})),wallMs:71894.824});
// behavior: budget.build-roof-pinned
test('roof engineering budget is pinned and accepts baseline and inclusive limit',()=>{
 assert.deepEqual(BUILD_ROOF_BUDGET,{blocks:200,maxWallMs:90000,minBlocksPerMin:130});
 assert.ok(Object.isFrozen(BUILD_ROOF_BUDGET));
 assert.ok(assertBuildRoofBudget(valid())>=130);
 assert.equal(assertBuildRoofBudget({...valid(),wallMs:90000}),200*60000/90000);
});
test('roof rejects slower, missing, extra, duplicated and rejected placements',()=>{
 for(const wallMs of [90000.001,100000,0,-1,NaN,Infinity,undefined])assert.throws(()=>assertBuildRoofBudget({...valid(),wallMs}));
 assert.throws(()=>assertBuildRoofBudget({...valid(),placed:199}),/placed count/);
 assert.throws(()=>assertBuildRoofBudget({...valid(),placements:valid().placements.slice(1)}),/action count/);
 assert.throws(()=>assertBuildRoofBudget({...valid(),placements:[...valid().placements,valid().placements[0]]}),/action count/);
 const duplicate=valid();duplicate.placements[199]=duplicate.placements[0];
 assert.throws(()=>assertBuildRoofBudget(duplicate),/duplicate/);
 for(const status of ['rejected','failed','cancelled']) {
  const refused=valid();refused.results[0]={status};assert.throws(()=>assertBuildRoofBudget(refused),/rejected\/failed/);
 }
});
