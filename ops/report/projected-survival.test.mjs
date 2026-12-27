import test from 'node:test';
import assert from 'node:assert/strict';
import { validProjectedResult } from './projected-result.mjs';
import { privatePayload } from '../../connector/wire-log.mjs';
const projected = evidence => privatePayload({ status: 'done', code: 'lit', note: '', evidence }, 'result', '.result');
test('projected optional torch preserves conditional pos requirement without leaking raw text', () => {
  assert.equal(validProjectedResult('mc.torch', projected({ placed: false })), true);
  assert.equal(validProjectedResult('mc.torch', projected({ placed: true })), false);
  assert.equal(validProjectedResult('mc.torch', projected({ placed: true, pos: { x: 1, y: 64, z: 2 } })), true);
  assert.equal(validProjectedResult('mc.torch', projected({ placed: true, pos: { x: 'bad', y: 64, z: 2 } })), false);
});
test('projected mc.query legend accepts only hashed keys and values', () => {
  const raw = { status: 'done', code: 'observed', note: '', evidence: { what: 'voxel_projection', truncated: false,
    legend: { '#': 'minecraft:stone', '.': '' }, top_view: ['#.'], side_view: ['#.'] } };
  const valid = result => validProjectedResult('mc.query', result);
  const safe = privatePayload(raw, 'result', '.result');
  assert.equal(valid(safe), true);
  assert.equal(valid(raw), false);
  const evidenceKey = name => Object.keys(privatePayload({ [name]: null }, '', '.result.evidence'))[0];
  const legendKey = evidenceKey('legend');
  const [hashedKey, hashedValue] = Object.entries(safe.evidence[legendKey])[0];
  const withLegend = legend => ({ ...safe, evidence: { ...safe.evidence, [legendKey]: legend } });
  assert.equal(valid(withLegend({ [hashedKey]: 'minecraft:stone' })), false);
  assert.equal(valid(withLegend({ '#': hashedValue })), false);
  assert.equal(valid(withLegend({ [hashedKey]: 1 })), false);
  const tooMany = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [evidenceKey(String(i)), hashedValue]));
  assert.equal(valid(withLegend(tooMany)), false);
});
