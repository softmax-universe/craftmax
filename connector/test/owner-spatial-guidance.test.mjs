// Source guidance contract, not a live-model compliance/accuracy claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {clearGuide,groundingGuide,cogentGuides} from '../capability-catalog.mjs';

test('Pip resolves spatial bounds by observing, never asks players for numeric corners or floor',()=>{
  for(const guide of [clearGuide,groundingGuide]){
    assert.match(guide,/Never ask the player for numeric.*corner coordinates or numeric floor_y/);
    assert.match(guide,/OwnerSnapshot/);
    assert.match(guide,/fly to the target area/);
    assert.match(guide,/mc_query structure/);
    assert.match(guide,/plain visual\/spatial terms/);
    assert.match(guide,/stone cathedral or the wooden horse/);
    assert.ok(cogentGuides.includes(guide));
  }
  assert.doesNotMatch(cogentGuides.join('\n'),/ask the owner for the protected floor Y/);
  assert.match(clearGuide,/if still uncertain, do not clear/);
  assert.match(clearGuide,/never lower it/);
});
