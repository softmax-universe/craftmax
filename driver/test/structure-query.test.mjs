import test from 'node:test';
import assert from 'node:assert/strict';
import { validateParams, validateResult } from '../src/schema.mjs';

const pos={x:13,y:65,z:1};
const params=args=>({body:'h_pip',deadline_s:10,args});
const done=evidence=>({status:'done',code:'queried',note:'',evidence});
const structure={what:'structure',found:true,bounds:{min:pos,max:{x:42,y:70,z:20}},
  block_count:600,truncated:false,materials:[{block:'minecraft:stone_bricks',count:600}],roof_y:70};
test('structure optional seed and floor validate through the public wire',()=>{
  for(const args of [{what:'structure'},{what:'structure',seed:pos},{what:'structure',seed:pos,floor_y:64}])
    assert.equal(validateParams('mc.query',params(args)).ok,true);
  for(const args of [{what:'structure',seed:{x:1,z:2}},{what:'structure',seed:{...pos,y:1.5}},
    {what:'structure',floor_y:'64'},{what:'structure',max_visited:100000},
    {what:'ground',seed:pos},{what:'inventory',floor_y:64}])
    assert.equal(validateParams('mc.query',params(args)).ok,false,JSON.stringify(args));
});
test('structure found, empty and partial results are discriminated and bounded',()=>{
  assert.equal(validateResult('mc.query',done(structure)).ok,true);
  assert.equal(validateResult('mc.query',done({...structure,truncated:true})).ok,true);
  const empty={what:'structure',found:false,bounds:null,block_count:0,truncated:false,materials:[],roof_y:null};
  assert.equal(validateResult('mc.query',done(empty)).ok,true);
  for(const patch of [{found:false},{bounds:null},{roof_y:null},{block_count:8193},{materials:[]},
    {blocks:[]},{inventory:[]},{roof_y:'70'},{materials:[{block:'stone',count:1}]}])
    assert.equal(validateResult('mc.query',done({...structure,...patch})).ok,false,JSON.stringify(patch));
  for(const key of Object.keys(structure)) {
    const missing={...structure};delete missing[key];assert.equal(validateResult('mc.query',done(missing)).ok,false,key);
  }
  assert.equal(validateResult('mc.query',done({...empty,block_count:1})).ok,false);
  assert.equal(validateResult('mc.query',done({what:'ground',ground:null,found:false})).ok,false);
});
