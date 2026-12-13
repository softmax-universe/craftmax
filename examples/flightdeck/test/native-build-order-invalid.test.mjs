import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderBuildBatch } from '../native-build-order.mjs';

test('malformed step envelopes cannot disappear through goto elision', () => {
  const hop = { skill: 'goto', args_json: '{"x":0,"y":65,"z":0}' };
  const place = { skill: 'place', args_json: '{"x":0,"y":64,"z":0,"block":"minecraft:stone"}' };
  for (const malformed of [{ ...hop, unexpected: true }, { ...hop, args_json: null }, null, ['goto']]) {
    const decision = { actions: [malformed, place] };
    assert.equal(orderBuildBatch(decision, { playProfile: 'creative-sandbox' }), decision,
      'preserve invalid decision unchanged for guest rejection');
  }
  const decision = { actions: [hop, { ...place, unexpected: true }] };
  assert.equal(orderBuildBatch(decision, { playProfile: 'creative-sandbox' }), decision);
});
