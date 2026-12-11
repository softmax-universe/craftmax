import test from 'node:test';
import assert from 'node:assert/strict';
import { playProfile, replyModeForBody } from '../play-profile.mjs';

const body = (data_class, creative) => ({owner:{data_class},capabilities:{creative}});

test('play profile is derived per body, with unknown classification restrictive', () => {
  for (const classification of [undefined, null, 'minor', 'unknown', 'ADULT']) {
    assert.equal(playProfile(body(classification, true)), 'public-minor');
    assert.equal(replyModeForBody(body(classification, true)), 'strict-allowlist');
  }
  for (const missing of [undefined, null, {}, {capabilities:{creative:true}}]) {
    assert.equal(playProfile(missing), 'public-minor');
  }
  assert.equal(playProfile(body('adult', true)), 'creative-sandbox');
  for (const creative of [undefined, false, 'true', 1]) {
    assert.equal(playProfile(body('adult', creative)), 'survival');
    assert.equal(replyModeForBody(body('adult', creative)), 'blocklist-moderation');
  }
  assert.equal(replyModeForBody(body('adult', true)), 'blocklist-moderation');
});

test('profiles do not inherit another body or trust a supplied profile label', () => {
  const creative = body('adult', true), survival = body('adult', false), minor = body('minor', true);
  assert.deepEqual([creative, survival, minor].map(playProfile), ['creative-sandbox', 'survival', 'public-minor']);
  creative.capabilities.creative = false;
  minor.play_profile = 'creative-sandbox';
  assert.deepEqual([creative, survival, minor].map(playProfile), ['survival', 'survival', 'public-minor']);
  assert.equal(replyModeForBody(minor), 'strict-allowlist');
});
test('creative-helper alias is boolean and never elevates non-adults',()=>{
  for(const data_class of ['adult','minor',undefined])for(const value of [true,false,'true',1]) {
    assert.equal(playProfile({owner:{data_class},capabilities:{'creative-helper':value}}),
      data_class!=='adult'?'public-minor':value===true?'creative-sandbox':'survival');
  }
});
