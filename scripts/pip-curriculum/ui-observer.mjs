// Thin daemon UI observer. No legacy state endpoint, model or polling reducer.
import { openDeck, uiHygiene } from '../smoke-coglet/dom.mjs';
export async function inspectPage(page) {
  const result = { checked: false, snapshots: [], violations: [] };
  try {
    await uiHygiene(page); result.checked = true;
    result.snapshots.push({ label: 'daemon-observer', text: await page.locator('body').innerText() });
  } catch (error) { result.violations.push({ check: 'daemon-ui', reason: error.message }); }
  return result;
}
export async function inspectUI(url) {
  const deck = await openDeck(url);
  try {
    const result = await inspectPage(deck.page);
    result.violations.push(...deck.pageErrors.map(reason => ({ check: 'pageerror', reason })));
    return result;
  } finally { await deck.close(); }
}
