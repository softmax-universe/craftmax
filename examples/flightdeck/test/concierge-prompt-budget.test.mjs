import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerMessages, PLANNER_PROMPT_BYTES } from '../native-planner-prompt.mjs';
import { recallPrompt } from '../native-recall.mjs';

test('optional Fast routing cannot displace essential planner context', () => {
  const base = {instruction:'Plan',catalog:{skills:[]},owner_request:'Build',adapter_receipts_json:['old receipt','new receipt'],padding:''};
  let low = 0, high = 64000;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    try { plannerMessages(JSON.stringify({...base,padding:'x'.repeat(mid)}), {}); low = mid; }
    catch { high = mid; }
  }
  const document = {...base,padding:'x'.repeat(low - 20)};
  const expected = plannerMessages(JSON.stringify(document), {});
  const actual = plannerMessages(JSON.stringify({...document,fast_concierge:[
    {mode:'start',intent:'Build',context_hint:'a'.repeat(200)},
    {mode:'steer',intent:'Blue',context_hint:'b'.repeat(200)},
  ]}), {});
  assert.deepEqual(actual, expected);
});
test('custom prompt drops optional routing before failing the budget', () => {
  const literal = 'Owner request\n\nFast concierge routing notes (advisory): Keep these words.';
  const host = {
    timeline: {recall: () => [{ago_s: 2, text: 'Walked east'}]},
    registry: {recall: () => ({builds: [{name: 'Oak hut',
      bounds: {min: {x: 0, y: 64, z: 0}, max: {x: 1, y: 65, z: 1}},
      center: {x: 0, y: 64, z: 0}, floor_y: 64, materials: ['oak_planks']}]})},
  };
  const recalled = recallPrompt.call(host, literal);
  assert.match(recalled, /Recent Timeline.*\n[^]*Walked east/);
  assert.match(recalled, /Remembered Builds.*\n[^]*Oak hut/);
  const routing = [{context_hint: 'Generated route ' + 'a'.repeat(200)}];
  assert.match(plannerMessages(recalled, {}, [], routing).prompt, /Generated route/);
  const padding = 'x'.repeat(PLANNER_PROMPT_BYTES - Buffer.byteLength(recalled) - 20);
  const prompt = recallPrompt.call(host, padding + literal);
  assert.deepEqual(plannerMessages(prompt, {}, [], routing), {prompt, userPrompt: prompt});
  assert.throws(() => plannerMessages('x'.repeat(20) + prompt, {}, [], routing), /budget/);
});
