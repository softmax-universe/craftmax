import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMessage, validateResult } from '../src/schema.mjs';

// behavior: safety.area-limit-2000
test('area receipts represent configured limits through 2000, never 2001', () => {
  for (const [op, code] of [['mc.clear_area','area_cleared'], ['mc.fill_area','area_filled'], ['mc.blueprint','blueprint_built'], ['mc.collect','collected']]) {
    const changed = Array.from({ length: 2000 }, (_, x) => ({ pos: { x, y: 64, z: 0 }, from: 'minecraft:air', to: 'minecraft:dirt' }));
    const skipped = changed.map(({ pos }) => ({ pos, code: 'not_in_claim' }));
    const result = { status: 'done', code, note: '', evidence: { changed, skipped: [], completed: 2000 } };
    assert.equal(validateResult(op, result).ok, true, op);
    result.evidence.changed = []; result.evidence.skipped = skipped; result.evidence.completed = 0;
    assert.equal(validateResult(op, result).ok, true, op);
    result.evidence.skipped.push(skipped[0]);
    assert.equal(validateResult(op, result).ok, false, op);
    result.evidence.skipped = []; result.evidence.changed = [...changed, changed[0]];
    assert.equal(validateResult(op, result).ok, false, op);
    result.evidence.changed = []; result.evidence.completed = 2001;
    assert.equal(validateResult(op, result).ok, false, op);
  }
});

test('blueprint dimension wire envelope permits configured 2000-cell strips', () => {
  const action = { jsonrpc: '2.0', id: 'large', method: 'mc.blueprint', params: {
    body: 'h_one', deadline_s: 60, args: { x: 0, y: 64, z: 0, shape: 'floor', block: 'minecraft:dirt', size: { x: 2000, y: 1, z: 1 } },
  } };
  assert.equal(validateMessage('to_adapter', action).ok, true);
  action.params.args.size.x = 2001;
  assert.equal(validateMessage('to_adapter', action).ok, false);
});
