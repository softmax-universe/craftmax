import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actWithApproach } from '../native-approach.mjs';
for (const code of ['occupied', 'protected', 'not_in_claim', 'out_of_reach', 'too_far']) {
  test(`auto-approach only retries distance refusals: ${code}`, async () => {
    const calls = [];
    const refusal = { source: 'adapter', result: { status: 'rejected', code } };
    const outcome = await actWithApproach({ op: 'mc.place', args: { x:10,y:85,z:21 },
      playProfile: 'creative-sandbox', deadline_s: 10,
      act: async op => { calls.push(op); return op === 'mc.goto' ? {source:'adapter',result:{status:'done'}} : refusal; } });
    assert.equal(outcome, refusal);
    assert.deepEqual(calls, ['out_of_reach', 'too_far'].includes(code) ? ['mc.place','mc.goto','mc.place'] : ['mc.place']);
  });
}
