import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage} from '../src/schema.mjs';
const act = orient => validateMessage('to_adapter', {jsonrpc:'2.0',id:'smart',method:'mc.place',params:{body:'h_pip',deadline_s:10,args:{block:'minecraft:oak_stairs',x:1,y:64,z:0,orient}}});
test('semantic placement orientation accepts exactly one strict variant', () => {
  for (const orient of [{ascend:'north'},{ascend:'east'},{face_toward:{x:2,y:64,z:0}},{face_away_from:{x:-30000000,y:-2048,z:30000000}}]) {
    const result = act(orient); assert.equal(result.ok,true,JSON.stringify(result.errors));
  }
  for (const orient of [null,{},[],{ascend:'up'},{ascend:'north',extra:1},{ascend:'north',face_toward:{x:0,y:64,z:0}},{face_toward:{x:0,z:0}},{face_toward:{x:0,y:64,z:0,extra:1}},{face_toward:{x:0.5,y:64,z:0}},{face_away_from:{x:30000001,y:64,z:0}}]) {
    assert.equal(act(orient).ok,false,JSON.stringify(orient));
  }
});
