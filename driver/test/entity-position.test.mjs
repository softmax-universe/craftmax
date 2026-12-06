import test from 'node:test';
import assert from 'node:assert/strict';
import {entityPosition} from '../conformance/entity-position.mjs';
import {serverPos} from '../conformance/fixture.mjs';

const failed = '[AI] Pip has the following entity data: [4.618491479683925d, 78.00000000030892d, 4.3444691803468105E-4d]';
test('US-OWN-14 helper witness parses the exact failed main observation', async () => {
  const expected = {x:4.618491479683925,y:78.00000000030892,z:4.3444691803468105E-4};
  assert.deepEqual(entityPosition(failed), expected);
  assert.deepEqual(await serverPos({e:{uuid:'fixture-body'},r:{run:async command=>{
    assert.equal(command,'data get entity fixture-body Pos');return failed;
  }}}), expected);
});
test('shared owner/helper witness accepts signed exponents and ordinary SNBT doubles', () => {
  for (const [text, expected] of [
    ['Owner has the following entity data: [-1.2e-7d, 7.8E+1d, -2.5E-4d]',{x:-1.2e-7,y:78,z:-2.5e-4}],
    ['Owner has the following entity data: [0.0d, 78.0d, -5.0d]',{x:0,y:78,z:-5}],
  ]) assert.deepEqual(entityPosition(text), expected);
  for (const text of ['No entity was found','[NaNd, 78d, 0d]','[1E-d, 78d, 0d]']) assert.throws(()=>entityPosition(text));
});
