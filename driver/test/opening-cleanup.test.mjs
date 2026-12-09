import {test} from 'node:test';
import assert from 'node:assert/strict';
import {restoreOpening} from '../conformance/opening-cleanup.mjs';

test('opening cleanup acquires fresh operator custody after restart closed the fixture', async () => {
  const calls = [];
  const f = {r: {run() {throw new Error('closed pre-restart socket');}}};
  await restoreOpening(async () => {
    calls.push('connect');
    return {async run(command) {calls.push(command);return 'helper: opening all';}, close() {calls.push('close');}};
  });
  assert.deepEqual(calls, ['connect', 'helper open all', 'close']);
  assert.throws(() => f.r.run(), /closed pre-restart/);
});

for (const failure of ['command', 'response']) test(`opening cleanup releases fresh custody on ${failure} failure`, async () => {
  let closed = 0;
  await assert.rejects(restoreOpening(async () => ({
    async run() {if (failure === 'command') throw new Error('operator unavailable');return 'permission denied';},
    close() {closed++;},
  })), failure === 'command' ? /operator unavailable/ : /helper: opening/);
  assert.equal(closed, 1);
});

test('opening cleanup propagates connection failure, never reports restored policy', async () => {
  await assert.rejects(restoreOpening(async () => {throw new Error('server unavailable');}), /server unavailable/);
});
