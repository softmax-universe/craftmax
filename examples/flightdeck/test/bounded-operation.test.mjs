import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundedOperation } from '../bounded-operation.mjs';
import { conciergeFace, boundedFaceReply } from '../concierge-face.mjs';

test('already aborted operations never run and do not leak an unhandled rejection', async () => {
  const abort = new AbortController(); abort.abort(Error('stopped'));
  let ran = false;
  await assert.rejects(boundedOperation(() => { ran = true; }, { timeoutMs: 20, signal: abort.signal }), /stopped/);
  assert.equal(ran, false);
});

test('late adapter rejection is consumed after timeout, and late dispatch is fenced', async () => {
  let reject, signal;
  await assert.rejects(boundedOperation(s => { signal = s; return new Promise((_, r) => { reject = r; }); }, { timeoutMs: 20 }), /timed out/);
  assert.equal(signal.aborted, true);
  reject(Error('late adapter failure'));
  await new Promise(setImmediate);
});

test('concurrent recovery cancellation of advisory Face is not a Deck error', async () => {
  const warnings = [], product = { dispatchAbort: new AbortController() };
  await conciergeFace({ ensureProduct: async () => {}, live: () => true,
    speak: signal => {
      const pending = boundedFaceReply({ act: () => new Promise(() => {}) }, product, 'helper', 'On it', () => true, signal, 100);
      product.dispatchAbort.abort();
      return pending;
    },
    warn: warning => warnings.push(warning), timeoutMs: 100 });
  assert.deepEqual(warnings, []);
  await conciergeFace({ ensureProduct: async () => {}, live: () => true,
    speak: () => { throw Error('delivery failed'); },
    warn: warning => warnings.push(warning), timeoutMs: 100 });
  assert.match(warnings[0].message, /delivery failed/);
});

test('stalled product startup cannot wedge concierge Face or emit a late reply', async () => {
  let ready, spoken = false;
  const startup = new Promise(resolve => { ready = resolve; }), warnings = [];
  const result = await conciergeFace({ ensureProduct: () => startup, live: () => true,
    speak: () => { spoken = true; }, warn: w => warnings.push(w), timeoutMs: 20 });
  assert.equal(result, undefined);
  assert.match(warnings[0].message, /Face reply timed out/);
  ready(); await new Promise(setImmediate);
  assert.equal(spoken, false);
});
