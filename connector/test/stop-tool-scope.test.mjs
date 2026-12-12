import test from 'node:test';
import assert from 'node:assert/strict';
import {registration} from '../capability-catalog.mjs';
import {actionSchema} from '../../driver/src/schema.mjs';

test('model Stop stays bare while trusted wire Stop supports restrictive custody', () => {
  const connector={routes:new Map([['h_fixture',{capabilities:{ops:['mc.stop']}}]])};
  const before=structuredClone(actionSchema('mc.stop'));
  const stop=registration(connector).actuators.find(a=>a.name==='mc_stop');
  assert.deepEqual(stop.args.anyOf[0].properties.args.properties,{});
  assert.equal(stop.args.anyOf[0].properties.args.additionalProperties,false);
  assert.equal(stop.args.anyOf[1].properties.owner_stop_epoch,undefined);
  assert.ok(before.properties.args.properties.owner_stop_epoch);
  assert.deepEqual(actionSchema('mc.stop'),before,'registration must not mutate the wire schema');
});
