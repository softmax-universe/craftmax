import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeProduct } from '../native-product.mjs';

function product(extra = {}) {
  const calls = [];
  const p = Object.assign(Object.create(NativeProduct.prototype), {
    pendingSurprises: [], observation: '{"method":"mc.state","params":{"data":{"x":1}}}',
    check() { calls.push('check'); },
    async flushObservation() { calls.push('observation'); },
    async flushSteering() { calls.push('steer'); this.steering = []; this.steeringFlush = undefined; },
    async native(_guest, _source, kind, payload) { calls.push({ kind, payload }); },
  }, extra);
  return { p, calls };
}

test('receipt and sampled observation use one ordered commit', async () => {
  const { p, calls } = product();
  await p.commitReceipt(0, 'action', '7'.repeat(32), '{}');
  assert.equal(calls.length, 2);
  assert.equal(calls[0], 'check');
  assert.equal(calls[1].payload.observation_wire_json, p.observation);
});

test('surprise, steering and oversized JSONL retain observation-before-receipt path', async () => {
  for (const extra of [{ pendingSurprises: [{}] }, { steering: ['stop building'] },
    { observation: '"'.repeat(16384) }]) {
    const { p, calls } = product(extra);
    await p.commitReceipt(0, 'action', '7'.repeat(32), '{}');
    assert.equal(calls[0], 'observation');
    assert.equal(calls.at(-1).kind, 'body.receipt');
    assert.equal(calls.at(-1).payload.observation_wire_json, undefined);
    if (extra.steering) assert.equal(calls[1], 'steer');
  }
});

test('custody revocation cannot commit the coalesced receipt', async () => {
  const { p, calls } = product({ check() { throw Error('revoked'); } });
  await assert.rejects(p.commitReceipt(0, 'action', '7'.repeat(32), '{}'), /revoked/);
  assert.deepEqual(calls, []);
});
