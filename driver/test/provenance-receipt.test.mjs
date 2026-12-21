import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateResult} from '../src/schema.mjs';

const receipt = provenance => ({status:'done',code:'broken',note:'',evidence:{
  changed:[{pos:{x:1,y:78,z:0},from:'minecraft:stone',to:'minecraft:air'}],held:null,
  ...(provenance === undefined ? {} : {provenance}),
}});

test('dig provenance is optional, closed vocabulary and never an identity',()=>{
  for(const p of [undefined,'self','helper','owner','human','unknown'])
    assert.equal(validateResult('mc.dig',receipt(p)).ok,true,String(p));
  for(const p of ['Owner','human:p_friend','helper:h_body/p_owner','7e72cc57-551a-41b5-9c94-f125504950cd',null,{},true])
    assert.equal(validateResult('mc.dig',receipt(p)).ok,false,String(p));
  const extra=receipt('owner');extra.evidence.player='Friend';
  assert.equal(validateResult('mc.dig',extra).ok,false,'strict evidence remains strict');
});
