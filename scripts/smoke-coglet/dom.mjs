// Headless Chromium checks of the real Flightdeck page (S8 UI hygiene gate).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { auditFlightdeck } from './audit.mjs';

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
    await page.waitForSelector('#chat-list', { state: 'attached' });
    return { browser, page, pageErrors, close: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

const PANELS = [['memory', 'Memory'], ['build', 'Build Plan'], ['work', 'Work'], ['factory', 'Factory'], ['slow', 'Slow Prompt'], ['bus', 'Coglets & Bus']];

async function expand(page, id) {
  if (id === 'work') await expand(page, 'build');
  const hidden = await page.$eval(`#${id}-body`, n => n.hidden || (n.tagName === 'DETAILS' && !n.open));
  if (hidden) await page.click(`#${id}-toggle`);
  await page.waitForFunction(i => { const node = document.querySelector(`#${i}-body`); return !node.hidden && (node.tagName !== 'DETAILS' || node.open); }, id);
}

export async function panelText(page, id) {
  await expand(page, id);
  await page.waitForTimeout(400);
  return page.$eval(`#${id}-body`, n => n.innerText);
}

// S8: every panel structured + non-empty, hygiene gates. `expect` lists panel-specific needles.
export async function uiHygiene(page, { expect = {} } = {}) {
  const out = {};
  const snapshot = await page.evaluate(async()=> (await fetch('/api/overview')).json());
  assert.ok(!snapshot.status?.hud || snapshot.status?.hud_source === 'voice', 'action bar contains only player subtitles');
  assert.ok(!(snapshot.recent_events ?? []).some(e=>e.type==='hud.update' && e.data?.source==='task'), 'helper work never publishes HUD events');
  const removed = await page.$$eval('#rack-expand,#rack-minimize,.rack-actions,#action-follow,#action-goto,#action-inventory,#action-notice', nodes => nodes.map(n => n.id || n.className));
  assert.deepEqual(removed, [], 'bulk panel and direct helper action controls are removed');
  for (const [id, title] of PANELS) {
    const text = await panelText(page, id);
    out[id] = text;
    assert.ok(text.trim().length > 20, `${title} panel is non-empty`);
    assert.doesNotMatch(text, /\[object Object\]|undefined|NaN/, `${title} renders structured values`);
    assert.doesNotMatch(text, /^\s*[{[]\s*"/m, `${title} has no raw JSON dump`);
    for (const needle of expect[id] ?? []) assert.match(text, needle, `${title} contains ${needle}`);
  }
  const dom = await page.evaluate(() => {
    const visible = n => { const r = n.getBoundingClientRect(); const s = getComputedStyle(n); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !n.closest('[hidden]'); };
    const pres = [...document.querySelectorAll('pre')].filter(visible).map(n => n.innerText.slice(0, 80));
    return { pres, copyJson: [...document.querySelectorAll('button')].filter(b => /Copy (?:Memory )?JSON/.test(b.textContent) || b.getAttribute('aria-label') === 'Copy JSON').length,
      body: document.body.innerText,
      pills: ['filter-ops', 'filter-tools', 'filter-thought', 'filter-hud', 'filter-scope'].map(id => [id, !!document.getElementById(id), document.getElementById(id)?.textContent?.trim()]) };
  });
  assert.deepEqual(dom.pres, [], 'no visible raw <pre> dumps');
  assert.equal(dom.copyJson, 0, 'Copy JSON controls are removed');
  assert.doesNotMatch(dom.body, /HUD · /, 'no literal "HUD · " prefix');
  assert.doesNotMatch(dom.body, /\b\d+\.\d+\s?ms\b/, 'latencies are rounded integers');
  for (const [id, present] of dom.pills) assert.ok(present, `${id} filter pill present`);
  // Field-by-field audit: expands every panel/tab/<details>/coglet/hop/task and rejects placeholder or legacy values.
  const audit = await auditFlightdeck(page);
  return { panels: out, dom, audit };
}

// Thought vs Reply filter pills. With thoughts in the feed, toggling the pill must change what is shown and
// toggle back; on a fresh boot (nothing thought yet) the pill must at least flip its pressed state.
export async function thoughtReplyFilter(page, hasThoughts) {
  // Receipt elapsed counters keep ticking independently of the Thought filter.
  const chat = () => page.$eval('#chat-list', n => {
    let text = n.innerText;
    n.querySelectorAll('[data-turn-ack]').forEach(node => { text = text.replace(node.innerText, ''); });
    return text;
  });
  const pressed = () => page.$eval('#filter-thought', n => n.getAttribute('aria-pressed'));
  const before = await chat(), p0 = await pressed();
  await page.click('#filter-thought');
  await page.waitForTimeout(250);
  const toggled = await chat(), p1 = await pressed();
  await page.click('#filter-thought');
  await page.waitForTimeout(250);
  const restored = await chat();
  assert.notEqual(p0, p1, 'Thought pill flips aria-pressed');
  assert.equal(before, restored, 'Thought pill toggles back');
  if (hasThoughts) assert.notEqual(before, toggled, 'Thought pill changes the feed');
}

export async function settingsPanel(page) {
  await page.click('#settings');
  await page.waitForTimeout(400);
  const text = await page.$eval('#settings-popover', n => n.innerText);
  assert.ok(text.trim().length > 40, 'Settings non-empty');
  assert.doesNotMatch(text, /^\s*[{[]\s*"/m, 'Settings is not a raw JSON dump');
  const rows = await page.$$eval('#settings-popover table tr', r => r.length);
  assert.equal(rows, 4, `Settings is a structured table (header + active Fast/Slow/Factory rows), got ${rows}`);
  for (const role of ['Fast', 'Slow', 'Factory']) assert.match(text, new RegExp(role), `Settings lists ${role}`);
  assert.equal(await page.$('#model-face'), null, 'retired Face selector is absent');
  assert.equal(await page.$$eval('#model-pickers select', nodes => nodes.length), 3, 'only active model roles have selectors');
  const models = await page.$$eval('#model-pickers select option', o => o.map(x => x.textContent));
  assert.ok(models.length >= 2, 'model catalog has real choices: ' + models.join(','));
  return { text, models };
}
