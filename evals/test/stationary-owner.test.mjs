import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayerOwner} from '../owner/player.mjs';

test('stationary observers fail closed rather than pretending to walk', async () => {
  const owner = new PlayerOwner({});
  owner.client = {bot:{physicsEnabled:false}};
  await assert.rejects(owner.walkTo({x:0,y:77,z:0}), /walkTo requires owner physics/);
});
