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
      if (path === '/api/command') return {ok:true,result:{guest:{committed:{journal:{status:'committed'}}},stop:{result:{status:'done',code:'stopped'}}}};
      return { accepted: true };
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
test('deadline slides while observed work progresses but stays bounded', async () => {
  let n = 0;
  const value = await until(async () => ++n >= 8 && 'done', { timeoutMs: 250, progress: () => n });
  assert.equal(value, 'done');
  await assert.rejects(until(async () => { n++; return false; }, { timeoutMs: 150, maxMs: 450, progress: () => n }),
    /Observation timed out; action not retried/);
  await assert.rejects(until(async () => false, { timeoutMs: 150, progress: () => 0 }), /Observation timed out/);
});
test('hallway-style long build with steady receipts settles instead of timing out', async t => {
  const output = mkdtempSync(join(tmpdir(), 'hallway-progress-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const started = Date.now(), entries = [];
  const o = { server_session: 's', status: { connected: true, busy: false }, state: { body: 'pip' }, chat: [] };
  const deck = {
    overview: async () => {
      const working = o.chat.length && Date.now() - started < 2400;
      const s = structuredClone(o); s.status.busy = Boolean(working);
      if (!working && o.chat.length && !s.chat.some(m => m.id === 'reply')) s.chat.push({ id: 'reply', role: 'cogent' });
      return s;
    },
    get: async () => {
      // One fresh receipt per poll while the helper builds; never idle for a whole budget.
      if (o.chat.length && Date.now() - started < 2400) entries.push({ seq: entries.length + 1, kind: 'action', phase: entries.length % 2 ? 'result' : 'dispatch-attempt', source: 'adapter', id: `a${entries.length}`, op: 'mc.fill_area' });
      return { entries: [...entries] };
    },
    post: async path => {
      if (path === '/api/chat') o.chat.push({ id: 'user', role: 'owner' });
      if (path === '/api/command') return {ok:true,result:{guest:{committed:{journal:{status:'committed'}}},stop:{result:{status:'done',code:'stopped'}}}};
      return { accepted: true };
    },
  };
  const report = await run({ episode: 'christmas-tree', output, timeoutMs: 1000 }, {
    ownedFixture: true, gaze: { x: 344, y: 76, z: 8 }, deck, player: { gaze: async () => {} },
  });
  assert.doesNotMatch(JSON.stringify(report), /Observation timed out/);
  assert.ok(Date.now() - started > 1000, 'build outlasted the base observation budget');
});
// #941: L2 `stories` adds two floors to the cottage. The helper emits receipts
// (including rejected/timed-out/retried ones) for longer than the base budget, and
// the owner-visible failure was "Observation timed out; action not retried" while the
// helper was still working (the trailing fill_area `interrupted` was only the runner's cleanup Stop).
function storiesDeck({ workMs, receiptsWhileBusy }) {
  const started = Date.now(), entries = [];
  const o = { server_session: 's', status: { connected: true, busy: false }, state: { body: 'pip' }, chat: [],
    memory: { world: { builds: [{ id: 'cottage' }] } } };
  const working = () => o.chat.length && Date.now() - started < workMs;
  const outcomes = [['done', 'area_filled'], ['rejected', 'out_of_reach'], ['timed_out', 'deadline'], ['done', 'area_filled']];
  return { started, entries, deck: {
    overview: async () => {
      const s = structuredClone(o); s.status.busy = Boolean(working());
      if (!working() && o.chat.length) s.chat.push({ id: 'reply', role: 'cogent' });
      return s;
    },
    get: async () => {
      if (working() && (receiptsWhileBusy || entries.length === 0)) {
        const n = entries.length, [status, code] = outcomes[Math.floor(n / 2) % outcomes.length];
        entries.push(n % 2 === 0
          ? { seq: n + 1, kind: 'action', phase: 'dispatch-attempt', id: `s${n}`, op: 'mc.fill_area' }
          : { seq: n + 1, kind: 'action', phase: 'result', source: 'adapter', id: `s${n - 1}`, op: 'mc.fill_area', receipt: { result: { status, code } } });
      }
      return { entries: [...entries] };
    },
    post: async path => {
      if (path === '/api/chat') o.chat.push({ id: 'user', role: 'owner' });
      if (path === '/api/command') return { ok: true, result: { guest: { committed: { journal: { status: 'committed' } } }, stop: { result: { status: 'done', code: 'stopped' } } } };
      return { accepted: true };
    },
  } };
}
test('stories episode keeps observing while the helper emits mixed-outcome receipts past the base budget', async t => {
  const output = mkdtempSync(join(tmpdir(), 'stories-progress-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const { started, deck } = storiesDeck({ workMs: 2400, receiptsWhileBusy: true });
  const report = await run({ episode: 'stories', output, timeoutMs: 1000 }, {
    ownedFixture: true, deck, player: { gaze: async () => {} }, latencyBudget: { submit_to_first_action_ms: 20000 },
  });
  assert.doesNotMatch(JSON.stringify(report), /Observation timed out/);
  assert.equal(report.status, 'completed', JSON.stringify(report));
  assert.equal(report.results[0].status, 'completed');
  assert.equal(report.results[0].id, 'stories');
  assert.ok(Date.now() - started > 1000, 'build outlasted the base observation budget');
});
test('stories episode with a stalled helper (no new receipts) still fails at the base budget', async t => {
  const output = mkdtempSync(join(tmpdir(), 'stories-stalled-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const { started, deck } = storiesDeck({ workMs: 60000, receiptsWhileBusy: false });
  const report = await run({ episode: 'stories', output, timeoutMs: 1000 }, {
    ownedFixture: true, deck, player: { gaze: async () => {} },
  });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0].reason, /Observation timed out; action not retried/);
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2000,
    `stalled observation must exhaust its 1000ms budget, not the 3000ms progress cap: ${elapsed}ms`);
});
// #949: L2 hallway (two clears + fills in 96-cell parcels) kept emitting receipts past the 3x
// progress cap added for #934; the runner then failed with "Observation timed out; action not
// retried" and its cleanup Stop surfaced as a trailing clear_area `interrupted` receipt.
test('progressing work outlasting 3x the stall budget still settles (#949)', async () => {
  let n = 0;
  const started = Date.now();
  const value = await until(async () => { n++; return Date.now() - started > 900 && 'done'; },
    { timeoutMs: 250, progress: () => n });
  assert.equal(value, 'done');
  assert.ok(Date.now() - started > 750, 'work outlasted the old 3x cap');
});
test('hallway clear_area run past 3x the base budget settles instead of timing out (#949)', async t => {
  const output = mkdtempSync(join(tmpdir(), 'hallway-949-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const started = Date.now(), entries = [], workMs = 3600;
  const o = { server_session: 's', status: { connected: true, busy: false }, state: { body: 'pip' }, chat: [],
    memory: { world: { builds: [{ id: 'hallway' }] } } };
  const working = () => o.chat.length && Date.now() - started < workMs;
  const deck = {
    overview: async () => {
      const s = structuredClone(o); s.status.busy = Boolean(working());
      if (!working() && o.chat.length) s.chat.push({ id: 'reply', role: 'cogent' });
      return s;
    },
    get: async () => {
      if (working()) {
        const n = entries.length;
        entries.push(n % 2 === 0
          ? { seq: n + 1, kind: 'action', phase: 'dispatch-attempt', id: `c${n}`, op: 'mc.clear_area' }
          : { seq: n + 1, kind: 'action', phase: 'result', source: 'adapter', id: `c${n - 1}`, op: 'mc.clear_area', receipt: { result: { status: 'done', code: 'area_cleared' } } });
      }
      return { entries: [...entries] };
    },
    post: async path => {
      if (path === '/api/chat') o.chat.push({ id: 'user', role: 'owner' });
      if (path === '/api/command') return { ok: true, result: { guest: { committed: { journal: { status: 'committed' } } }, stop: { result: { status: 'done', code: 'stopped' } } } };
      return { accepted: true };
    },
  };
  const report = await run({ episode: 'hallway', output, timeoutMs: 1000 }, {
    ownedFixture: true, deck, player: { gaze: async () => {} }, latencyBudget: { submit_to_first_action_ms: 20000 },
  });
  assert.doesNotMatch(JSON.stringify(report), /Observation timed out/);
  assert.equal(report.results[0].id, 'hallway');
  assert.equal(report.results[0].status, 'completed', JSON.stringify(report));
  assert.ok(Date.now() - started > 3000, 'build outlasted the old 3x progress cap');
});
// #951: the L2 `stories` repeat of #949 — mixed-outcome fill_area receipts kept arriving past
// the old 3x progress cap, then the runner's cleanup Stop produced the trailing `interrupted` receipt.
test('stories episode with steady receipts past 3x the base budget settles instead of timing out (#951)', async t => {
  const output = mkdtempSync(join(tmpdir(), 'stories-951-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const { started, deck } = storiesDeck({ workMs: 3600, receiptsWhileBusy: true });
  const report = await run({ episode: 'stories', output, timeoutMs: 1000 }, {
    ownedFixture: true, deck, player: { gaze: async () => {} }, latencyBudget: { submit_to_first_action_ms: 20000 },
  });
  assert.doesNotMatch(JSON.stringify(report), /Observation timed out/);
  assert.equal(report.results[0].id, 'stories');
  assert.equal(report.results[0].status, 'completed', JSON.stringify(report));
  assert.ok(Date.now() - started > 3000, 'build outlasted the old 3x progress cap');
});
