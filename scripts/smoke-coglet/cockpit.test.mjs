// Real HTML/CSS acceptance; synthetic telemetry only, no daemon/world/model.
// Run: npm --prefix scripts/smoke-coglet ci && node --test scripts/smoke-coglet/cockpit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { daemonHTML } from '../../examples/flightdeck/coglet-router.mjs';

for (const width of [720, 1280]) {
  test(`Cockpit browser acceptance at ${width}px`, async () => {
    const html = daemonHTML();
    const requests = [], errors = [];
    const server = createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`);
      res.writeHead(req.url === '/' ? 200 : 404, { 'Content-Type': 'text/html' });
      res.end(req.url === '/' ? html : 'not found');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
      browser = await chromium.launch({
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROME_BIN,
        args: ['--no-sandbox']
      });
      const page = await browser.newPage({ viewport: { width, height: 600 } });
      page.on('pageerror', error => errors.push(String(error)));
      await page.addInitScript(() => {
        window.EventSource = class extends EventTarget {
          constructor() { super(); window.fixtureStream = this; }
          close() {}
        };
        window.emitFixture = (type, value) => window.fixtureStream.dispatchEvent(
          new MessageEvent(type, { data: JSON.stringify(value) }));
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const emit = (type, value) => page.evaluate(([t, v]) => window.emitFixture(t, v), [type, value]);
      const chats = Array.from({ length: 100 }, (_, i) => ({
        sequence: i + 1, type: 'chat', data: { role: i % 2 ? 'assistant' : 'user',
          text: `Fixture conversation ${i}: Build a stone wall, but leave the doorway open. `.repeat(3) }
      }));
      const plan = { sequence: 101, type: 'build-plan', data: {
        voxels: Array.from({ length: 18 }, (_, i) => ({ x: i % 6, y: 64 + i % 3, z: i % 4,
          block: `minecraft:fixture_material_${i}`, state: 'planned' }))
      } };
      const snapshot = { pid: 10, mode: 'resident', revision: 'browser-fixture', sequence: 101,
        panels: { memory: [], spend: [], chat: chats, 'build-plan': [plan] },
        retention: { scope: 'daemon_process', per_panel: 128 } };
      await emit('snapshot', snapshot);
      await page.locator('#filter-ops').click();
      await emit('event', { sequence: 102, type: 'fabric.receipt',
        data: { status: 'rejected', code: 'not_in_claim' } });
      const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await settle();
      assert.equal(await page.locator('#filter-ops').getAttribute('aria-pressed'), 'false');
      assert.match(await page.locator('#safety-notice').innerText(), /rejected: not_in_claim/);
      const geometry = () => page.evaluate(() => {
        const box = selector => {
          const node = document.querySelector(selector), r = node.getBoundingClientRect();
          return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
            scroll: node.scrollTop, maxScroll: node.scrollHeight - node.clientHeight };
        };
        return { chat: box('#chat-feed'), left: box('#conversation'), right: box('#instrument-rack'),
          instruments: box('#panel-build'), composer: box('.composer'), pin: box('#safety-notice'),
          documentWidth: document.documentElement.scrollWidth };
      });
      const before = await geometry();
      assert.ok(before.left.right <= before.right.x, 'panes remain side by side');
      assert.ok(before.left.width >= 290 && before.right.width >= 290, 'usable pane widths');
      assert.ok(before.chat.maxScroll > 500, 'populated conversation overflows');
      assert.ok(before.instruments.maxScroll > 0, 'populated instrument pane overflows');
      assert.ok(before.composer.bottom <= 600 && before.pin.bottom <= before.chat.y, 'composer and pin outside chat scroller');
      assert.ok(before.documentWidth <= width, 'no page horizontal overflow');
      await page.locator('#chat-feed').hover();
      await page.mouse.wheel(0, -100000);
      await page.waitForFunction(() => document.querySelector('#chat-feed').scrollTop === 0);
      const chatScrolled = await geometry();
      assert.equal(chatScrolled.instruments.scroll, before.instruments.scroll, 'chat scroll does not move instruments');
      assert.equal(chatScrolled.composer.y, before.composer.y);
      assert.equal(chatScrolled.pin.y, before.pin.y);
      // Over text, not the 3D canvas: there the wheel zooms by design.
      await page.locator('#build-summary').hover();
      await page.mouse.wheel(0, 1000);
      await page.waitForFunction(() => document.querySelector('#panel-build').scrollTop > 0);
      assert.equal((await geometry()).chat.scroll, 0, 'instrument scroll does not move chat');
      await emit('error', {});
      assert.match(await page.locator('#connection').innerText(), /incomplete/);
      assert.match(await page.locator('#stop-target').innerText(), /unverified/);
      assert.match(await page.locator('#safety-notice').innerText(), /rejected: not_in_claim/);
      await emit('open', {});
      await emit('snapshot', { ...snapshot, sequence: 102 });
      await settle();
      assert.match(await page.locator('#safety-notice').innerText(), /rejected: not_in_claim/);
      assert.equal(await page.locator('#filter-ops').getAttribute('aria-pressed'), 'false');
      await page.locator('#map-top').click();
      assert.equal(await page.locator('#map-3d-pane').isVisible(), false);
      assert.equal(await page.locator('#build-floor').isVisible(), true);
      for (const id of ['floor-up', 'floor-down', 'floor-auto']) {
        const control = page.locator('#' + id);
        await control.scrollIntoViewIfNeeded();
        const bounds = await control.boundingBox();
        assert.ok(bounds.x >= before.right.x && bounds.x + bounds.width <= width, `${id} fits pane`);
        await control.click();
        await settle();
        const label = await page.locator('#floor-y-label').innerText();
        assert.match(label, id === 'floor-up' ? /Y=66/ : id === 'floor-down' ? /Y=65/ : /Y=65 \(auto\)/);
      }
      const fits = async id => {
        const bounds = await page.locator('#' + id).boundingBox();
        assert.ok(bounds.width > 200 && bounds.x >= before.right.x && bounds.x + bounds.width <= width, `${id} fits pane`);
      };
      await fits('build-floor');
      await page.locator('#map-3d').click();
      assert.equal(await page.locator('#map-top-pane').isVisible(), false);
      assert.equal(await page.locator('#build-canvas').isVisible(), true);
      await fits('build-canvas');
      assert.equal(requests.some(r => r.startsWith('POST ') || r.includes('/api/')), false, 'view controls send no commands or diagnostics');
      assert.deepEqual(errors, [], 'no browser runtime errors');
      console.log(JSON.stringify({ viewport: { width, height: 600 }, browser: browser.version(), geometry: before,
        accepted: ['independent scrolling', 'pinned rejected receipt with Ops off', 'same-process reconnect snapshot', 'composer visible', '3D/top and floor controls', 'zero commands'] }));
    } finally {
      await browser?.close();
      await new Promise(resolve => server.close(resolve));
    }
  });
}
