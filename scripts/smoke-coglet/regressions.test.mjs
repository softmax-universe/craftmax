import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, realGoal, rememberedBuilds } from './regressions.mjs';

test('clean fields and full quantified goal pass', () => {
  cleanText('Healthy native Coglet runtime', 'panel');
  realGoal('Build 2 houses with oak floors and no roofs', [/2 houses/, /oak floors/, /no roofs/]);
  rememberedBuilds({memory:{'memory/world':{builds:[{name:'House'}]}}});
});
for (const bad of ['{"instruction":"build"}', 'unknown', 'available: false', 'Not observed', 'AIDE v4', 'Paper']) {
  test('rejects panel regression ' + bad, () => assert.throws(() => cleanText(bad, 'inspector')));
}
test('rejects confirmation goal and missing quantified goal part', () => {
  assert.throws(() => realGoal("Yes, that's what I meant.", []));
  assert.throws(() => realGoal('Build a house', [/2 houses/]));
});
test('rejects empty or missing build registry', () => {
  assert.throws(() => rememberedBuilds({}));
  assert.throws(() => rememberedBuilds({memory:{'memory/world':{builds:[]}}}));
});
