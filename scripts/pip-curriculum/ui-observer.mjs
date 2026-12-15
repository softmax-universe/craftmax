// Reuse S8's field-by-field browser audit; this adapter adds parity and repaint checks.
import { isDeepStrictEqual } from 'node:util';
import { openDeck, uiHygiene } from '../smoke-coglet/dom.mjs';
import { isConfirmation } from '../../examples/flightdeck/native-telemetry.mjs';

export async function inspectPage(page, {settleMs=1200} = {}) {
  const result={checked:false, snapshots:[], violations:[]};
  try {
    await uiHygiene(page);
    result.checked=true;
  } catch(error) { result.violations.push({check:'S8',reason:error.message}); }
  try {
    if (await page.$eval('#memory-body',n=>n.hidden)) await page.click('#memory-toggle');
    const search = page.locator('#memory-search');
    if (!(await search.isVisible())) await page.getByRole('button',{name:'Search memory',exact:true}).click();
    await search.fill('');
    await page.selectOption('#memory-search-scope','active');
    // Compare rendered disclosures to the read-only source; Memory no longer offers copy controls.
    const overview=await page.evaluate(async()=> (await fetch('/api/overview')).json());
    const body=overview.status?.body?.body ?? overview.status?.body;
    const world=overview.memory?.world;
    const timeline=overview.memory?.['memory/timeline']?.owner ?? overview.memory?.['memory/timeline']?.[body] ?? null;
    result.worldParity=true;
    result.timelineParity=true;
    await page.click('#memory-tab-timeline');
    const timelineRows=await page.$$eval('#memory-timeline [data-memory-entry]',nodes=>nodes.map(row=>{
      row.open=true;
      return row.dataset.timelineText ?? [...row.querySelectorAll('dt')].find(field=>field.textContent==='text')?.nextElementSibling?.innerText;
    }));
    result.timelineParity &&= isDeepStrictEqual(timelineRows,(timeline?.tiers?.l0 ?? timeline?.entries ?? []).map(e=>e.text));
    await page.click('#memory-tab-world');
    await page.$$eval('#memory-world details',nodes=>nodes.forEach(n=>{n.open=true;}));
    const worldText=await page.locator('#memory-world').innerText();
    result.worldParity &&= [...(world?.landmarks ?? []),...(world?.builds ?? [])].every(item=>
      [item.name ?? item.id,item.fact,...(item.materials ?? [])].filter(Boolean).every(value=>worldText.includes(String(value))));
    const goal=overview.native?.slow_loop?.active_goal;
    const raw=Array.isArray(overview.chat)?overview.chat.filter(m=>m.role==='user').map(m=>m.text):[];
    const goalFields=await page.$$eval('#current-goal',nodes=>nodes.map(n=>n.textContent));
    result.goalSynthesized=!!goal?.title && !isConfirmation(goal.title) && !raw.includes(goal.title) && goalFields.some(text=>text?.includes(goal.title));
    if (await page.$eval('#memory-body',n=>n.hidden)) await page.click('#memory-toggle');
    // Observe a real periodic refresh before checking replacement disclosure identities.
    await page.click('#memory-tab-world');
    const before=await page.$$eval('#memory-world details',nodes=>nodes.map(n=>{n.open=true;return n.querySelector('summary')?.textContent;}));
    await page.waitForResponse(r=>new URL(r.url()).pathname==='/api/introspect/slow-loop' && r.ok(),{timeout:10000});
    await page.waitForTimeout(settleMs);
    result.detailsStable=await page.$$eval('#memory-world details',(nodes,titles)=>titles.every(title=>nodes.some(n=>n.querySelector('summary')?.textContent===title && n.open)),before);
    result.snapshots=await page.evaluate(()=>[{label:'observer-final',text:document.body.innerText}]);
  } catch(error) { result.violations.push({check:'parity',reason:error.message}); }
  return result;
}

export async function inspectUI(url, options) {
  const deck=await openDeck(url);
  try {
    const result=await inspectPage(deck.page,options);
    result.violations.push(...deck.pageErrors.map(reason=>({check:'pageerror',reason})));
    return result;
  } finally { await deck.close(); }
}