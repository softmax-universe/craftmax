// Permanent dogfood gates. These run against the real page/runtime, not screenshots.
import assert from 'node:assert/strict';
import { panelText } from './dom.mjs';

export const removedChrome = '#rack-expand,#rack-minimize,.rack-actions,[id$="-solo"],#action-follow,#action-goto,#action-inventory,#action-notice,#orbit,#build-y,#zoom-in,#zoom-out';
export function cleanText(text, where) {
  assert.doesNotMatch(text, /\{\s*"instruction"\s*:|\[object Object\]|\bunknown\b|available\s*:\s*false|not observed|AIDE v4|\bPaper\b/i, `${where}: no raw/legacy/placeholder fields`);
}
export function rememberedBuilds(overview) {
  const builds = overview.memory?.['memory/world']?.builds ?? [];
  assert.ok(builds.length >= 1, 'memory/world records at least one observed build');
  return builds;
}
export function realGoal(goal, parts) {
  assert.ok(goal && goal.trim(), 'Slow Loop has a goal');
  assert.doesNotMatch(goal, /^\s*(?:yes[,!. ]*that's what I meant[.!]?|yes|okay|ok)[\s.!]*$/i, 'confirmation is not a goal');
  for (const part of parts) assert.match(goal, part, `goal retains ${part}`);
}

// Count real stream events, not just elapsed time. A dead SSE connection must fail.
export async function preserveOpenState(page) {
  await panelText(page, 'slow'); await panelText(page, 'memory'); await panelText(page, 'bus');
  await page.click('#memory-tab-skills');
  const policy = page.locator('#slow-layers details').filter({ has: page.locator('summary', { hasText: 'Standing Policy' }) }).first();
  const skill = page.locator('#memory-skills details.skill-row').first();
  const coglet = page.locator('#topology .topology-node').first();
  await policy.waitFor(); await skill.waitFor();
  assert.equal(await skill.evaluate(n => n.open), false, 'skill starts collapsed');
  await policy.evaluate(n => { n.open = true; }); await skill.evaluate(n => { n.open = true; });
  await coglet.click();
  await page.locator('#coglet-inspector').waitFor({ state: 'visible' });
  await inspectorSummary(page);
  const detail = page.locator('#coglet-inspector details').first();
  await detail.evaluate(n => { n.open = true; });
  const names = await page.locator('#coglet-inspector .coglet-summary strong').allTextContents();
  await page.evaluate(() => {
    window.__smokeStream = new EventSource('/api/stream'); window.__smokeTicks = 0;
    for (const kind of ['snapshot','state.update','native.context','coglet.status']) window.__smokeStream.addEventListener(kind, () => window.__smokeTicks++);
  });
  try {
    await page.waitForTimeout(3100);
    await page.waitForFunction(() => window.__smokeTicks >= 2, null, { timeout: 10000 });
    assert.equal(await policy.evaluate(n => n.open), true, 'L1 survives live SSE');
    assert.equal(await skill.evaluate(n => n.open), true, 'skill survives live SSE');
    assert.equal(await detail.evaluate(n => n.open), true, 'inspector disclosure survives live SSE');
    assert.equal(await page.locator('#coglet-inspector').isVisible(), true, 'inspector remains selected');
    assert.deepEqual(await page.locator('#coglet-inspector .coglet-summary strong').allTextContents(), names);
  } finally { await page.evaluate(() => window.__smokeStream.close()); }
}

export async function inspectorSummary(page) {
  const summary = page.locator('#coglet-inspector .coglet-summary');
  assert.equal(await summary.count(), 1, 'one compact coglet header (no duplicate State wall)');
  assert.equal(await summary.locator('button', { hasText: 'Copy JSON' }).count(), 1);
  assert.equal(await page.locator('#coglet-inspector svg.coglet-sparkline').count(), 2, 'latency and in/out activity sparklines');
  const recent = page.locator('#coglet-inspector details.coglet-recent');
  assert.equal(await recent.count(), 1, 'one Recent messages disclosure');
  assert.equal(await recent.evaluate(n => n.open), false, 'Inbox/Outbox start collapsed');
  const header = await summary.evaluate(n => ({ display: getComputedStyle(n).display, wrap: getComputedStyle(n).flexWrap }));
  assert.deepEqual(header, { display: 'flex', wrap: 'nowrap' }, 'compact single-row header');
}

export async function sessionRegressions(page) {
  assert.equal(await page.locator(removedChrome).count(), 0, 'removed chrome stays absent, even hidden');
  const buttons = await page.locator('#instrument-rack button').allTextContents();
  assert.ok(!buttons.some(t => /^(Solo|Expand All|Minimize All|Follow|Come Here|Sync Inv|Orbit(?: ·.*)?|[-+])$/.test(t.trim())), 'no removed controls by label');
  await preserveOpenState(page);
}
