import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage} from '../src/schema.mjs';

test('fill_area replacement modes and protected skips have their own wire contract', () => {
  const args = {x:0,y:80,z:0,x2:1,y2:80,z2:0,block:'minecraft:stone'};
  for (const mode of [undefined,'replace_air','replace_natural','overwrite']) {
    const params = {body:'h_one',args:{...args,...(mode ? {mode} : {})},deadline_s:10};
    const result = validateMessage('to_adapter',{jsonrpc:'2.0',id:'fill',method:'mc.fill_area',params});
    assert.equal(result.ok,true,JSON.stringify(result.errors));
  }
  const invalid = validateMessage('to_adapter',{jsonrpc:'2.0',id:'bad',method:'mc.fill_area',params:{body:'h_one',args:{...args,mode:'force'},deadline_s:10}});
  assert.equal(invalid.ok,false);
  for (const code of ['protected','occupied','already_placed']) {
    const result = {status:'done',code:'area_filled',note:'',evidence:{changed:[],completed:0,skipped:[{pos:{x:0,y:80,z:0},code}]}};
    assert.equal(validateMessage('to_runtime',{jsonrpc:'2.0',id:'fill',result},{op:'mc.fill_area'}).ok,true);
  }
});
