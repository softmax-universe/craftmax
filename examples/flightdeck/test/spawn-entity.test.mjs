import test from 'node:test';
import assert from 'node:assert/strict';
import {createProgressTracker} from '../sidecar.mjs';
import {NATIVE_DECISION_SCHEMA} from '../native-product.mjs';
import {validateParams,validateResult} from '../../../driver/src/schema.mjs';
const args={entity:'sheep',count:2,x:2,y:64,z:2};
const row={entity:'e_animal',kind:'sheep',pos:{x:2.5,y:64,z:2.5}};
const result=spawned=>({status:'done',code:'spawned',note:'',evidence:{spawned}});
test('spawn skill is advertised, schema bounded, receipt tracked without inventing animals',()=>{
  assert.ok(NATIVE_DECISION_SCHEMA.properties.action.anyOf[1].properties.skill.enum.includes('spawn_entity'));
  const params=args=>({body:'h_test',deadline_s:10,args});
  assert.equal(validateParams('mc.spawn_entity',params(args)).ok,true);
  for(const patch of [{entity:'wither'},{count:9},{count:0},{nbt:{}}]) assert.equal(validateParams('mc.spawn_entity',params({...args,...patch})).ok,false);
  assert.equal(validateResult('mc.spawn_entity',result([row])).ok,true);
  function progress(rows) {
    const t=createProgressTracker(); t.update('action.start',{id:'a',op:'mc.spawn_entity',args});
    return t.update('action.result',{id:'a',receipt:{source:'adapter',result:result(rows)}});
  }
  assert.deepEqual(progress([row]),{active:false,label:'mc.spawn_entity',done:1,total:2,unit:'animals spawned',pct:50});
  assert.equal(progress([row,row]).done,0);
  assert.equal(progress([{...row,kind:'cow'}]).done,0);
});
