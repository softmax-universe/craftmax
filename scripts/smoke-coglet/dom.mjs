// Headless Chromium checks of the real Flightdeck page (S8 UI hygiene gate).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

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

export async function uiHygiene(page) {
  for (const id of ['chat', 'memory-canvas', 'build-canvas', 'build-plan', 'spend', 'events'])
    assert.ok(await page.locator('#' + id).isVisible(), id + ' is visible');
  assert.match(await page.locator('body').innerText(), /Acceptance is not completion/);
  assert.equal(await page.locator('#settings,#model-pickers,#memory-search').count(), 0);
  return { mode: 'daemon-client' };
}
