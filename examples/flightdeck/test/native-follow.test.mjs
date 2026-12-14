import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actFollow, FOLLOW_SLICE_S } from '../native-approach.mjs';
const expiry = { source: 'adapter', result: { status: 'done', code: 'deadline_reached' } };

test('persistent follow renews past five seconds and one hour until explicitly revoked', async () => {
  let elapsed = 0, live = true;
  const calls = [];
  await actFollow({ args: { dist: 3 }, shouldContinue: () => live,
    act: async (op, args, deadline) => {
      calls.push({ op, args, deadline });
      elapsed += args.seconds;
      if (elapsed > 3600) live = false;
      return expiry;
    } });
  assert.ok(elapsed > 3600);
  assert.ok(calls.length > 1);
  assert.ok(calls.every(c => c.args.seconds === FOLLOW_SLICE_S && c.deadline === FOLLOW_SLICE_S));
});

test('explicit ten second follow stays one exact task', async () => {
  const calls = [];
  assert.equal(await actFollow({ args: { dist: 3, seconds: 10 },
    act: async (...args) => { calls.push(args); return expiry; } }), expiry);
  assert.deepEqual(calls, [['mc.follow', { dist: 3, seconds: 10 }, 10]]);
});

for (const result of [
  { source: 'adapter', result: { status: 'cancelled', code: 'stopped' } },
  { source: 'adapter', result: { status: 'failed', code: 'owner_offline' } },
  { source: 'adapter', result: { status: 'timed_out', code: 'deadline' } },
  { source: 'local', disposition: 'disconnected' },
]) test(`never renews ${JSON.stringify(result)}`, async () => {
  let calls = 0;
  assert.equal(await actFollow({ args: { dist: 3 }, act: async () => { calls++; return result; } }), result);
  assert.equal(calls, 1);
});

test('revocation before first dispatch prevents follow', async () => {
  let calls = 0;
  await actFollow({ args: { dist: 3 }, shouldContinue: () => false, act: async () => { calls++; } });
  assert.equal(calls, 0);
});

test('new directive during slice expiry cannot renew a zombie follow', async () => {
  let live = true, calls = 0;
  await actFollow({ args: { dist: 3 }, shouldContinue: () => live,
    act: async () => { calls++; live = false; return expiry; } });
  assert.equal(calls, 1);
});
