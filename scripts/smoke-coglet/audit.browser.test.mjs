import {inspectorAssets} from '../../examples/flightdeck/ui-inspector.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { nativeSidecarHTML } from '../../examples/flightdeck/ui.mjs';
import { auditFlightdeck } from './audit.mjs';
import { openDeck } from './dom.mjs';

test('S8 audits hidden Flightdeck fields in Chromium', async t => {
  const phrase = 'treat the target as unknown and ask for clarification';
  let overview;
  const server = createServer((req, res) => {
    const asset = inspectorAssets(req.url);
    if (asset) { res.writeHead(200,{'content-type':asset[0]}); res.end(asset[1]); return; }
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      const boot = '<script id="cm-boot-snapshot" type="application/json">' +
        JSON.stringify(overview).replaceAll('<', '\\u003c') + '</script>';
      res.end(nativeSidecarHTML.replace('<script>', () => boot + '<script>'));
    } else {
      // Stop EventSource reconnects and provide an empty Slow Loop response.
      res.writeHead(req.url === '/api/stream' ? 204 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ layers: [] }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  overview = {
    status: { connected: true, body: 'pip' },
    state: { body: 'pip', inventory: [{item:'dirt',count:1}] },
    native: { factory: { patches: {
      receipts: [{ status: 'done', kind: 'skill', target: 'fast', ms: 12.56 }],
      audit: [{ actor: 'factory', event: 'receipt', patch: 'patch-1', detail: 'Ready' }],
    } } },
    thoughts: [{ role: 'thought', text: phrase }],
    recent_events: [{ id: '1', type: 'hud.update', data: { body: 'dot', text: 'Working' } }],
    coglets: [{ name: 'paper', status: 'ready', code_revision: 'paper-build' }, { name: 'minecraft', status: 'ready', code_revision: 'product-build' }],
  };
  const deck = await openDeck(origin);
  try {
    await auditFlightdeck(deck.page);
    assert.equal(await deck.page.getAttribute('#filter-thought', 'aria-pressed'), 'false');
    // Simulate a live render reordering the topology between selection and inspection.
    await deck.page.evaluate(() => {
      document.addEventListener('click', event => {
        if (!event.target.closest('.fd-node')) return;
        setTimeout(() => {
          const nodes = [...document.querySelectorAll('.fd-node')];
          for (const node of nodes.reverse()) node.parentNode.append(node);
        }, 0);
      });
    });
    await auditFlightdeck(deck.page);

    overview.native.factory.patches.audit[0].detail = 'unknown factory audit field';
    overview.state.inventory[0].item = 'unknown vitals item';
    overview.state.owner = {looking_at:{block:'unknown vitals item',x:1,y:2,z:3}};
    overview.thoughts[0].text = phrase + ' · unknown thought field';
    overview.recent_events[0].data.text = 'unknown fleet HUD field';
    overview.coglets[1].code_revision = 'unknown product revision';
    await deck.page.evaluate(() => localStorage.clear());
    await deck.page.reload({ waitUntil: 'domcontentloaded' });
    // Verify the two nodes collide by display label and the seeded placeholders start concealed.
    await deck.page.locator('#bus-toggle').click();
    assert.deepEqual(await deck.page.locator('.fd-node').evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('aria-label'))), ['minecraft: ready', 'minecraft: ready']);
    assert.match(await deck.page.locator('#vitals').innerText(), /unknown vitals item/);
    assert.doesNotMatch(await deck.page.locator('body').innerText(), /unknown (?:factory|thought|fleet|product)/);
    await assert.rejects(auditFlightdeck(deck.page), error => {
      assert.match(error.message, /\(panel factory\).*unknown factory audit field/);
      assert.match(error.message, /\(panel vitals\).*unknown vitals item/);
      assert.match(error.message, /\(chat filter thought\).*unknown thought field/);
      assert.match(error.message, /\(chat filter scope\).*unknown fleet HUD field/);
      assert.match(error.message, /\(coglet 2 minecraft: ready\).*unknown product revision/);
      return true;
    });
    assert.deepEqual(deck.pageErrors, []);
  } finally {
    await deck.close();
  }
});
