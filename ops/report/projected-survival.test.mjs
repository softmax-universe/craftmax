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
