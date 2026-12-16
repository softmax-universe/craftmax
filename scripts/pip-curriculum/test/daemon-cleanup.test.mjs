// HTTP contract regression, not physical Fabric or live-model evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../../../examples/flightdeck/run.mjs';
import { run, chatCorrelation } from '../runner.mjs';

for (const mode of ['confirmed', 'admission-only', 'refused', 'uncertain-chat', 'interrupted']) {
  test(`curriculum cleanup uses daemon Stop contract: ${mode}`, async t => {
    const output = await mkdtemp(join(tmpdir(), 'curriculum-daemon-'));
    const posts = [];
    const server = createServer(async (req, res) => {
      let text = ''; for await (const chunk of req) text += chunk;
      const body = text ? JSON.parse(text) : null;
      if (body) posts.push({ path: req.url, body });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/overview') res.end(JSON.stringify({ server_session: 's', state: { body: 'h_pip' }, status: { connected: true, busy: false }, chat: [] }));
      else if (req.url === '/api/trace') res.end('{"entries":[]}');
      else if (req.url === '/api/chat') {
        if (mode === 'interrupted') process.emit('SIGTERM');
        if (mode === 'uncertain-chat') { res.writeHead(500); res.end('{}'); }
        else res.end(JSON.stringify({ accepted: true, correlation_id: body.correlation_id }));
      } else if (req.url === '/api/command') {
        res.end(JSON.stringify({ ok: true, result: { guest: { committed: { journal: { status: 'committed' } } },
          stop: mode === 'admission-only' ? null : { result: { status: mode === 'refused' ? 'refused' : 'done', code: 'stopped' } } } }));
      } else { res.writeHead(404); res.end('{}'); }
    });
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const ui = await launch({ COGLET_DAEMON_URL: `http://127.0.0.1:${server.address().port}`, COMMAND_DECK_PORT: '0' });
    t.after(async () => { await ui.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); await rm(output, { recursive: true, force: true }); });
    const report = await run({ origin: ui.origin, episode: 'bounce', output, timeoutMs: 1000 }, { ownedFixture: true, player: {} });
    assert.equal(report.status, 'failed', 'cleanup must not erase the original episode failure');
    const chat = posts.find(p => p.path === '/api/chat');
    assert.match(chat.body.correlation_id, /^[a-f0-9]{32}$/);
    const stops = posts.filter(p => p.path === '/api/command');
    assert.deepEqual(stops, [{ path: '/api/command', body: { op: 'stop', turn: chat.body.correlation_id, body: 'h_pip' } }]);
    assert.equal(posts.filter(p => p.path === '/api/chat').length, 1, 'ambiguous chat is never retried');
    const events = (await readFile(report.events, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(events.some(e => e.type === 'cleanup_failed'), ['admission-only', 'refused'].includes(mode));
  });
}

test('plain chat during an active turn reuses its correlation; idle chat mints a fresh one', () => {
  assert.equal(chatCorrelation('a'.repeat(32), false, true), 'a'.repeat(32), 'interruption carries the active correlation');
  assert.equal(chatCorrelation('a'.repeat(32), true, false), 'a'.repeat(32), 'explicit steer keeps the turn');
  const fresh = chatCorrelation('a'.repeat(32), false, false);
  assert.match(fresh, /^[a-f0-9]{32}$/); assert.notEqual(fresh, 'a'.repeat(32));
  assert.match(chatCorrelation(undefined, false, false), /^[a-f0-9]{32}$/);
});

test('interruption during an active turn is sent as steering on the active correlation', async t => {
  const output = await mkdtemp(join(tmpdir(), 'curriculum-steer-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const chats = []; let busy = false;
  const deck = {
    get: async () => ({ entries: [
      ...(chats.length ? [{ seq: 1, kind: 'action', phase: 'dispatch-attempt', id: 'f1', op: 'mc.follow' }] : []),
      ...(chats.length > 1 ? [{ seq: 2, kind: 'action', phase: 'result', id: 'f1', op: 'mc.follow', status: 'cancelled' },
        { seq: 3, kind: 'action', phase: 'dispatch-attempt', id: 'b1', op: 'mc.place_block' }] : []),
    ] }),
    overview: async () => ({ server_session: 's', state: { body: 'h_pip' }, status: { connected: true, busy }, chat: [] }),
    post: async (path, body) => {
      if (path === '/api/command') return { ok: true, result: { guest: { committed: { journal: { status: 'committed' } } }, stop: { result: { status: 'done', code: 'stopped' } } } };
      chats.push(body); busy = true; return { accepted: true, steering: body.steering === true };
    },
  };
  const gaze = { x: 0, y: 64, z: 0 };
  await run({ episode: 'follow-to-build', output, timeoutMs: 1500 }, { ownedFixture: true, deck, player: { gaze: async () => {}, close: async () => {} }, gaze });
  assert.ok(chats.length >= 2, 'episode sends a request then an interruption');
  assert.equal(chats[0].steering, undefined);
  assert.match(chats[0].correlation_id, /^[a-f0-9]{32}$/);
  assert.equal(chats[1].steering, true, 'interruption is explicit steering');
  assert.equal(chats[1].correlation_id, chats[0].correlation_id);
});
