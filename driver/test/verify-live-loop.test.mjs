import test from 'node:test';
import assert from 'node:assert/strict';
import {checkDeck,checkGaze,checkOwnerReceipt,checkSequence,checkHeard,checkFill,distance} from '../../demo/verify-live-loop-checks.mjs';

test('offline Deck state rejects disconnect, errors, wrong profile and stale ticks', () => {
  const view = {status:{connected:true,play_profile:'creative-sandbox'}, errors:[],
    state:{body:'pip',seq:1,data:{owner:{player:'owner',online:false}}}};
  const options={body:'pip',owner:'owner',online:false};
  assert.equal(checkDeck(view,options),1);
  assert.throws(()=>checkDeck(view,{...options,previous:1}),/stale/);
  for (const mutate of [v=>v.status.connected=false,v=>v.status.play_profile='survival',
    v=>v.errors.push('HUD sync failed'),v=>v.state.data.owner.online=true]) {
    const bad=structuredClone(view);mutate(bad);assert.throws(()=>checkDeck(bad,options));
  }
});
