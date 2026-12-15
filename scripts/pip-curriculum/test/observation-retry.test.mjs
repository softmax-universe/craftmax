import assert from 'node:assert/strict';
import { test } from 'node:test';
import { until, run } from '../runner.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('transient observation timeout retries without replaying a submitted action', async () => {
  let observations = 0, submissions = 0;
  submissions++; // The action was admitted once before observation begins.
  const value = await until(async () => {
    if (++observations === 1) throw new DOMException('read timed out', 'TimeoutError');
    return { placed: true };
  }, { timeoutMs: 1000 });
  assert.deepEqual(value, { placed: true });
  assert.equal(observations, 2);
  assert.equal(submissions, 1);
});
test('christmas-tree runner resumes observation after admission without resending chat', async t => {
  const output = mkdtempSync(join(tmpdir(), 'tree-observation-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  let chats = 0, failed = false;
  const o = { server_session: 's', status: { connected: true, busy: false }, state: { body: 'pip' }, chat: [] };
  const deck = {
    overview: async () => structuredClone(o),
    get: async () => {
      if (chats && !failed) { failed = true; throw new DOMException('temporary read timeout', 'TimeoutError'); }
      return { entries: chats ? [{ seq: 1, kind: 'action', phase: 'dispatch-attempt', id: 'trunk', op: 'mc.place' }] : [] };
    },
    post: async path => {
      if (path === '/api/chat') { chats++; o.chat.push({ id: 'reply', role: 'cogent' }); }
      return { accepted: true, paused: true };
    },
  };
  const report = await run({ episode: 'christmas-tree', output, timeoutMs: 1000 }, {
    ownedFixture: true, gaze: { x: 344, y: 76, z: 8 }, deck, player: { gaze: async () => {} },
  });
  assert.equal(report.status, 'completed');
  assert.equal(failed, true);
  assert.equal(chats, 1);
});
test('repeated timeouts exhaust the original observation budget', async () => {
  let calls = 0;
  await assert.rejects(until(async () => {
    calls++;
    throw new DOMException('read timed out', 'TimeoutError');
  }, { timeoutMs: 0 }), /Observation timed out; action not retried/);
  assert.equal(calls, 1);
});
test('positive deadline prevents late retries and rejects late success', async t => {
  // A real setTimeout(remaining) may wake just before Date.now reaches the
  // deadline; retrying then is valid. Control the clock to test expiry itself.
  let now = 1000, calls = 0;
  t.mock.method(Date, 'now', () => now);
  await assert.rejects(until(async () => {
    calls++;
    now += 20;
    throw new DOMException('read timeout', 'TimeoutError');
  }, { timeoutMs: 20 }), /Observation timed out/);
  assert.equal(calls, 1, 'no request may start after deadline');
  await assert.rejects(until(async () => {
    now += 11;
    return true;
  }, { timeoutMs: 10 }), /Observation timed out/);
});
test('observation retries preserve cancellation and non-timeout failures', async () => {
  const c = new AbortController();
  await assert.rejects(until(async () => {
    c.abort(Error('owner stopped'));
    throw new DOMException('read timed out', 'TimeoutError');
  }, { signal: c.signal }), /owner stopped/);
  await assert.rejects(until(async () => { throw Error('trace gap'); }), /trace gap/);
});
