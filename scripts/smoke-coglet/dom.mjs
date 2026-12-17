// Headless Chromium checks of the real Flightdeck page (S8 UI hygiene gate).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { findViolations } from '../pip-curriculum/ui-audit.mjs';

export async function openDeck(origin) {
  const { chromium } = await import('playwright-core');
  const candidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  const executablePath = process.env.PLAYWRIGHT_USE_BUNDLED === '1' ? undefined : candidates.find(existsSync);
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#chat', { state: 'attached' });
    return { browser, page, pageErrors, close: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

async function assertCleanS8(page, label) {
  const text = await page.locator('body').innerText();
  const violations = findViolations([{ label, text }]);
  assert.deepEqual(violations, [], `S8 UI hygiene violations on ${label}: ${JSON.stringify(violations)}`);
}

export async function uiHygiene(page) {
  await page.locator('#tab-transcript').click();
  for (const id of ['nav-tabs', 'pip-state-hud', 'chat-feed', 'input', 'stop', 'resume']) {
    assert.ok(await page.locator('#' + id).isVisible(), id + ' is visible');
  }
  await assertCleanS8(page, 'transcript');

  await page.locator('#tab-intentions').click();
  for (const id of ['mind-summary', 'intentions-log']) {
    assert.ok(await page.locator('#' + id).isVisible(), id + ' is visible on tab-intentions');
  }
  await assertCleanS8(page, 'intentions');

  await page.locator('#tab-memory').click();
  for (const id of ['memories-filter', 'memory-canvas', 'memory-feed']) {
    assert.ok(await page.locator('#' + id).isVisible(), id + ' is visible on tab-memory');
  }
  await assertCleanS8(page, 'memories');

  await page.locator('#tab-coglets').click();
  await page.locator('#raw-details').evaluate(d => { d.open = false; });
  for (const [cogTab, ids] of [
    ['coglet-tab-product', ['build-canvas', 'build-floor', 'mission-card']],
    ['coglet-tab-coworld', ['coworld-radar', 'helper-pill', 'coworld-vitals']],
    ['coglet-tab-memory', ['coglet-memory-body']],
    ['coglet-tab-face', ['coglet-face-body', 'ptt', 'duplex']],
    ['coglet-tab-fast', ['coglet-fast-body']],
    ['coglet-tab-slow', ['coglet-slow-body']],
    ['coglet-tab-factory', ['coglet-factory-body']],
  ]) {
    await page.locator('#' + cogTab).click();
    for (const id of ids) {
      assert.ok(await page.locator('#' + id).isVisible(), id + ' is visible on ' + cogTab);
    }
    await assertCleanS8(page, cogTab);
  }

  await page.locator('#raw-details').evaluate(d => { d.open = true; });
  for (const id of ['pause', 'spend', 'events', 'build-plan', 'chat', 'memory-detail']) {
    assert.ok(await page.locator('#' + id).isVisible(), id + ' is visible inside raw-details');
  }
  await page.locator('#raw-details').evaluate(d => { d.open = false; });

  await page.locator('#tab-errors').click();
  assert.ok(await page.locator('#errors-feed').isVisible(), 'errors-feed is visible on tab-errors');
  await assertCleanS8(page, 'errors');

  await page.locator('#tab-transcript').click();
  assert.equal(await page.locator('#settings,#model-pickers,#memory-search').count(), 0);
  return { mode: 'daemon-client' };
}
