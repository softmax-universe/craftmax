import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannerMessages } from '../native-planner-prompt.mjs';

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
  const prompt = 'x'.repeat(63900);
  const enriched = prompt + '\n\nFast concierge routing notes (advisory): ' + JSON.stringify([{context_hint:'a'.repeat(200)}]);
  assert.deepEqual(plannerMessages(enriched, {}), plannerMessages(prompt, {}));
});
