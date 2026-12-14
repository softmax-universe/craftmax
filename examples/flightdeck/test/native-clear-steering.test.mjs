import test from 'node:test';
import assert from 'node:assert/strict';
import { actWithApproach } from '../native-approach.mjs';

const args = { x: 0, y: 65, z: 0, x2: 11, y2: 72, z2: 11, floor_y: 64 };
const suppressed = () => Object.assign(Error('steering suppressed dispatch'), { steeringNotDispatched: true });

test('later steering suppression retains confirmed bulk progress', async () => {
  let calls = 0;
  const out = await actWithApproach({ op: 'mc.clear_area', args, playProfile: 'creative-sandbox',
    act: async () => {
      if (++calls === 2) throw suppressed();
      return { source: 'adapter', result: { status: 'done', code: 'area_cleared',
        evidence: { completed: 96, skipped: [] } } };
    } });
  assert.equal(calls, 2);
  assert.equal(out.source, 'coordinator');
  assert.equal(out.result.status, 'cancelled');
  assert.equal(out.result.evidence.completed, 96);
  assert.equal(out.result.evidence.chunks_completed, 1);
});

test('first-chunk suppression remains definitely not dispatched', async () => {
  await assert.rejects(actWithApproach({ op: 'mc.clear_area', args, playProfile: 'creative-sandbox',
    act: async () => { throw suppressed(); } }), error => error.steeringNotDispatched === true);
});
