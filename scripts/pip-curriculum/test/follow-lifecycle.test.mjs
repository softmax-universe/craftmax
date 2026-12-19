// Offline curriculum lifecycle proof, not physical Fabric or model acceptance.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../runner.mjs';

async function fixture(t, { episode = 'follow-me', failMove = false, refuseStop = false, changeBinding = false, sequence = false, refuseResume = false, throwStop = false, lateAck = 0 } = {}) {
  const output = mkdtempSync(join(tmpdir(), 'follow-lifecycle-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const o = { server_session: 's', status: { connected: true, busy: false },
    state: { body: 'pip', data: { pos: { x: 0, y: 64, z: 0 }, owner: { pos: { x: 0, y: 64, z: 0 } } } }, chat: [] };
  const entries = [], posts = [], moves = [];
  let paused = false, ackPending = false, polls = 0;
  const deck = {
    overview: async () => {
      // The Slow ack lands on the 4th overview after the last waypoint. The old code sent
      // Stop on the 3rd (observe + Stop's own binding check), so Stop cancelled the ack.
      if (ackPending && (episode !== 'follow-me' || moves.length >= 3) && ++polls >= lateAck) { ackPending = false; o.chat.push({ id: 'late-ack', role: 'cogent', text: 'Following you.' }); }
      return structuredClone(o);
    },
    get: async () => ({ entries: structuredClone(entries) }),
    post: async (path, value) => {
      posts.push({ path, value, waypoints: moves.length });
      if (path === '/api/chat') {
        assert.equal(paused, false, 'daemon rejects chat while paused');
        o.status.busy = /^follow /.test(value.text); // standing Actor: busy until Stop
        if (lateAck) ackPending = true; else o.chat.push({ id: 'reply-' + posts.length, role: 'cogent', text: 'Following you.' });
        entries.push({ seq: entries.length + 1, kind: 'action', phase: 'dispatch-attempt', id: 'leg-' + posts.length, op: 'mc.follow' });
      } else if (path === '/api/command' && value.op === 'stop') {
        paused = true; ackPending = false; // Stop cancels an unsent acknowledgement
        if (throwStop) throw new DOMException('uncertain Stop', 'TimeoutError');
        if (refuseStop) return { ok: true }; // admission is not completion
        o.status.busy = false;
        return { ok: true, result: { guest: { committed: { journal: { status: 'committed' } } },
          stop: { result: { status: 'done', code: 'stopped' } } } };
      } else if (path === '/api/command' && value.op === 'resume') {
        if (refuseResume) return { ok: true, result: { paused: true } };
        paused = false;
        return { ok: true, result: { paused: false } };
      } else throw Error('Unexpected endpoint: ' + path);
      return { accepted: true };
    },
  };
  const report = await run({ ...(sequence ? { level: 'L0' } : { episode }), output, timeoutMs: lateAck ? 400 : 50 }, {
    ownedFixture: true, deck,
    player: { requireHelper: async () => {}, move: async delta => {
      moves.push(delta);
      if (failMove) throw Error('Helper did not converge');
      if (changeBinding && moves.length === 3) o.server_session = 'replacement';
    } },
  });
  return { report, moves, posts };
}

test('follow-me observes three waypoints then stops the standing Actor before settling', async t => {
  const { report, moves, posts } = await fixture(t);
  assert.equal(report.status, 'completed', JSON.stringify(report.results));
  assert.equal(moves.length, 3);
  assert.equal(posts.filter(p => p.path === '/api/chat').length, 1, 'never replay the owner request');
  assert.match(posts[0].value.correlation_id, /^[a-f0-9]{32}$/);
  assert.equal(posts[1].value.turn, posts[0].value.correlation_id);
  assert.equal(posts.length, 2, 'Stop is not repeated in cleanup');
  assert.ok(posts.some(p => p.path === '/api/command' && p.value.op === 'stop' && p.waypoints === 3), 'stop only after waypoint evidence');
});

test('missing waypoint evidence is still a failure, not a successful Stop', async t => {
  const { report, moves } = await fixture(t, { failMove: true });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0].reason, /did not converge/);
  assert.equal(moves.length, 1);
});
test('unconfirmed follow Stop fails instead of completing or replaying chat', async t => {
  const { report, posts } = await fixture(t, { refuseStop: true });
  assert.equal(report.status, 'failed');
  assert.equal(report.results[0].reason, 'Follow Stop unconfirmed');
  assert.equal(posts.filter(p => p.value.op === 'stop').length, 1, 'uncertain Stop is not replayed');
  assert.equal(posts.filter(p => p.path === '/api/chat').length, 1);
});
test('uncertain Stop transport is never repeated by cleanup', async t => {
  const { report, posts } = await fixture(t, { throwStop: true });
  assert.equal(report.status, 'failed');
  assert.equal(posts.filter(p => p.value.op === 'stop').length, 1);
});

test('confirmed Stop resumes before the next episode with a fresh chat correlation', async t => {
  const { report, posts } = await fixture(t, { sequence: true });
  assert.equal(report.status, 'completed', JSON.stringify(report.results));
  assert.equal(report.results.length, 5);
  const resume = posts.findIndex(p => p.value.op === 'resume');
  assert.ok(resume > 0);
  assert.equal(posts[resume - 1].value.op, 'stop');
  assert.equal(posts[resume + 1].path, '/api/chat');
  assert.notEqual(posts[resume + 1].value.correlation_id, posts[resume].value.turn);
});

test('unconfirmed Resume never admits the next episode', async t => {
  const { report, posts } = await fixture(t, { sequence: true, refuseResume: true });
  assert.equal(report.status, 'failed');
  assert.match(report.results.at(-1).reason, /Resume unconfirmed/);
  assert.equal(posts.at(-1).value.op, 'resume');
});

test('changed binding cannot receive the curriculum Stop', async t => {
  const { report, posts } = await fixture(t, { changeBinding: true });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0].reason, /binding lost/);
  assert.equal(posts.filter(p => p.path === '/api/command' && p.value.op === 'stop').length, 0);
});

test('follow-dot is a standing Actor: stopped after observed follow dispatch, never left to time out (#1093)', async t => {
  const { report, posts } = await fixture(t, { episode: 'follow-dot' });
  assert.equal(report.status, 'completed', JSON.stringify(report.results));
  assert.equal(posts.filter(p => p.path === '/api/chat').length, 1, 'never replay the owner request');
  assert.equal(posts.filter(p => p.value.op === 'stop').length, 1, 'confirmed Stop is not repeated in cleanup');
  assert.equal(posts[1].value.op, 'stop');
  assert.equal(posts[1].value.turn, posts[0].value.correlation_id);
});

test('follow-dot unconfirmed Stop fails without replaying chat or Stop', async t => {
  const { report, posts } = await fixture(t, { episode: 'follow-dot', refuseStop: true });
  assert.equal(report.status, 'failed');
  assert.equal(report.results[0].reason, 'Follow Stop unconfirmed');
  assert.equal(posts.filter(p => p.value.op === 'stop').length, 1);
  assert.equal(posts.filter(p => p.path === '/api/chat').length, 1);
});

test('follow Stop waits for the Slow acknowledgement instead of cancelling it into a timeout (#1117)', async t => {
  const { report, posts } = await fixture(t, { lateAck: 4 });
  assert.equal(report.status, 'completed', JSON.stringify(report.results));
  assert.equal(posts.filter(p => p.path === '/api/chat').length, 1, 'never replay the owner request');
  assert.equal(posts.filter(p => p.value.op === 'stop').length, 1);
});

test('follow-standing Stop also waits for the acknowledgement (#1117)', async t => {
  const { report } = await fixture(t, { lateAck: 4, episode: 'follow-dot' });
  assert.equal(report.status, 'completed', JSON.stringify(report.results));
});
