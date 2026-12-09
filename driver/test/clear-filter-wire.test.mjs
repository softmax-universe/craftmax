import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage} from '../src/schema.mjs';

test('filtered clear receipt passes BOTH generic result and operation schemas over the wire',()=>{
  const result={status:'done',code:'area_cleared',note:'',evidence:{changed:[],completed:0,
    skipped:[{pos:{x:0,y:82,z:0},code:'filtered'}]}};
  const actual=validateMessage('to_runtime',{jsonrpc:'2.0',id:'filtered-native',result},{op:'mc.clear_area'});
  assert.equal(actual.ok,true,JSON.stringify(actual.errors));
  for(const op of ['mc.fill_area','mc.blueprint']){
    const wrong={...result,code:op==='mc.fill_area'?'area_filled':'blueprint_built'};
    assert.equal(validateMessage('to_runtime',{jsonrpc:'2.0',id:'wrong-op',result:wrong},{op}).ok,false);
  }
});
