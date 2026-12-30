import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { httpDeck, DECK_COMMAND_TIMEOUT_MS, DECK_READ_TIMEOUT_MS, DECK_READ_ATTEMPTS } from '../runner.mjs';

// #1231: a busy Flightdeck can answer slower than the old fixed 10s per-request cap.
// Cleanup Stop (a POST to /api/command) aborted with "The operation was aborted due to
// timeout". Reads retry transient timeouts; the Stop command gets a longer budget.
async function server(t, handler) {
  const hits = [];
  const s = createServer((req, res) => { hits.push(`${req.method} ${req.url}`); handler(req, res, hits.length); });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections?.(); s.close(); });
  return { origin: `http://127.0.0.1:${s.address().port}`, hits };
}
const json = (res, body, ms = 0) => setTimeout(() => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); }, ms);

test('slow /api/command Stop is not aborted by the short read timeout (#1231)', async t => {
  const { origin, hits } = await server(t, (req, res) => json(res, { ok: true }, 300));
  const deck = httpDeck(origin, new AbortController().signal, { readTimeoutMs: 100, commandTimeoutMs: 2000 });
  assert.deepEqual(await deck.post('/api/command', { op: 'stop' }), { ok: true });
  assert.equal(hits.length, 1);
});

test('POSTs are never replayed after a timeout', { timeout: 10000 }, async t => {
  // Expire the request only after the server has received it: a wall-clock
  // 100ms budget can expire before fetch connects on a busy CI worker.
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  const { origin, hits } = await server(t, () => {
    deadline.abort(new DOMException('Request timeout', 'TimeoutError'));
  });
  const deck = httpDeck(origin, new AbortController().signal, { readTimeoutMs: 100, commandTimeoutMs: 100 });
  await assert.rejects(deck.post('/api/command', { op: 'stop' }), { name: 'TimeoutError' });
  assert.deepEqual(hits, ['POST /api/command']);
  // A retry with the already-aborted signal might not reach the server. Count
  // attempts too, so that replay bugs cannot hide behind the injected signal.
  assert.equal(timeout.mock.callCount(), 1);
  assert.deepEqual(timeout.mock.calls[0].arguments, [100]);
});

test('idempotent reads retry a transient timeout', async t => {
  const { origin, hits } = await server(t, (req, res, n) => n === 1 ? undefined : json(res, { server_session: 's' }));
  const deck = httpDeck(origin, new AbortController().signal, { readTimeoutMs: 100, readAttempts: 3 });
  assert.deepEqual(await deck.overview(), { server_session: 's' });
  assert.equal(hits.length, 2);
});

test('read retries stop when the run signal aborts', async t => {
  const { origin, hits } = await server(t, () => {});
  const c = new AbortController();
  const deck = httpDeck(origin, c.signal, { readTimeoutMs: 1000, readAttempts: 3 });
  const p = deck.overview(); setTimeout(() => c.abort(Error('Curriculum interrupted')), 50);
  await assert.rejects(p, /interrupted/);
  assert.equal(hits.length, 1);
});

test('default Stop budget exceeds the read budget', () => {
  assert.ok(DECK_COMMAND_TIMEOUT_MS > DECK_READ_TIMEOUT_MS);
  assert.ok(DECK_READ_ATTEMPTS > 1);
});
