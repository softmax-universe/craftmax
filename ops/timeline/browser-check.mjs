// Optional real-browser acceptance probe; Playwright is deliberately not a
// runtime/report dependency. Install it separately and supply its module URL.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { main, readNDJSON } from '../timeline.mjs';
import { stuckStory } from './story.mjs';
const {chromium}=await import(process.env.CRAFTMAX_PLAYWRIGHT ?? 'playwright');
const dir=mkdtempSync(join(tmpdir(),'timeline-browser-'));
let browser;
try {
  const log=join(dir,'wire.jsonl'), journal=join(dir,'mind.jsonl'), pagePath=join(dir,'timeline.html');
  const story=stuckStory(log,journal);
  const output=main([log,'--body',story.body,'--journal',journal,'--out',pagePath]);
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({offline:true,viewport:{width:1280,height:900}});
  const page=await context.newPage(),network=[],errors=[];
  page.on('request',r=>{if(/^https?:/i.test(r.url()))network.push(r.url());});
  page.on('pageerror',e=>errors.push(e.message));
  await context.route(/^https?:\/\//,route=>route.abort());
  await page.goto(pathToFileURL(pagePath).href);
  assert.equal(await page.title(),'Helper timeline and triage');
  assert.equal(await page.locator('h1').innerText(),'Helper timeline');
  assert.equal(await page.locator('.triage-entry').count(),1);
  assert.match(await page.locator('.cause h3').innerText(),/stuck\/come \(1\)/);
  const count=await page.locator('tbody tr').count();assert.equal(count,readNDJSON(log).length);
  await page.locator('.triage-entry > a').click();
  const target=await page.locator('.triage-entry > a').getAttribute('href');
  assert.equal(await page.locator(target).count(),1);
  const detail=page.locator('tbody details').first();await detail.locator('summary').click();
  assert.equal(await detail.getAttribute('open'),'');
  assert.match(await detail.innerText(),/Private payload withheld/);
  const text=await page.locator('body').innerText();
  for(const raw of [story.owner,story.body,story.help,'come here','recorded fixture request','recorded fixture reply'])assert.ok(!text.includes(raw));
  assert.match(text,/owner-[a-f0-9]{64}/);
  if(process.env.CRAFTMAX_TIMELINE_SCREENSHOT)await page.screenshot({path:process.env.CRAFTMAX_TIMELINE_SCREENSHOT,fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile page overflow');
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  const html=readFileSync(pagePath,'utf8');assert.doesNotMatch(html,/<script|https?:\/\//);
  console.log(JSON.stringify({probe:'T-VIZ-timeline/browser',offline:true,rendered_rows:count,triage_entries:1,cause:'stuck/come',network_requests:network.length,page_errors:errors.length,details_expand:true,triage_anchor:true,mobile_no_page_overflow:true,raw_player_text_matches:0,cli:output}));
} finally {
  if(browser)await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
