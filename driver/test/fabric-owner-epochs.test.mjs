import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateEvent} from '../src/schema.mjs';

test('Fabric appearance accepts bounded owner presence and Stop epochs without relaxing owner shape',()=>{
  const {message:{params}}=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url)));
  Object.assign(params.data.owner,{presence_epoch:'11111111-1111-4111-8111-111111111111',
    stop_epoch:'22222222-2222-4222-8222-222222222222'});
  assert.equal(validateEvent('body.appeared',params).ok,true);
  for(const value of ['',null,1,'x'.repeat(37)]) {
    params.data.owner.presence_epoch=value;
    assert.equal(validateEvent('body.appeared',params).ok,false);
  }
  delete params.data.owner.presence_epoch;
  assert.equal(validateEvent('body.appeared',params).ok,true,'legacy appearance stays valid');
  params.data.owner.unreviewed_epoch='no';
  assert.equal(validateEvent('body.appeared',params).ok,false,'owner remains closed');
});
