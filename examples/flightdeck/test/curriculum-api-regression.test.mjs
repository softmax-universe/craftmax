import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { launch } from '../run.mjs';
import { httpDeck } from '../../../scripts/pip-curriculum/runner.mjs';

// Public curriculum startup contract, exercised against the active launcher.
// This is transport compatibility evidence only, not Fabric or model acceptance.
test('active Flightdeck supports curriculum overview before any turn admission', async t => {
  const requests = [];
  const daemon = createServer((req, res) => {
    requests.push(req.url);
    // Match the resident daemon's currently available routes. In particular,
    // never invent an overview/binding that its native owner cannot supply.
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { state: 'ready' } }));
    } else { res.writeHead(404); res.end(); }
  });
  await once(daemon.listen(0, '127.0.0.1'), 'listening');
  t.after(async () => {
    daemon.closeAllConnections();
    await new Promise(resolve => daemon.close(resolve));
  });
  const runtime = await launch({
    COGLET_DAEMON_URL: `http://127.0.0.1:${daemon.address().port}`,
    COMMAND_DECK_PORT: '0',
  });
  t.after(() => runtime.close());
  const deck = httpDeck(runtime.origin, t.signal);
  const overview = await deck.overview();
  assert.equal(typeof overview.status?.connected, 'boolean');
  assert.equal(typeof overview.server_session, 'string');
  assert.ok(overview.server_session.length > 0);
  assert.ok(requests.every(path => !path.includes('command')), 'read must not admit work');
});
