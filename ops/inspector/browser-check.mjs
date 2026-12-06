// Actual offline Chromium proof. Install Playwright outside runtime dependencies.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {roofFixture} from './fixture.mjs';
import {buildInspector,renderInspector} from '../inspector.mjs';
import {readNDJSON} from '../timeline.mjs';
import {writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.CRAFTMAX_PLAYWRIGHT??'playwright');
const dir=mkdtempSync(join(tmpdir(),'inspector-browser-'));let browser;
try{
 let path=process.argv[2];
 if(!path){const log=join(dir,'wire.jsonl'),f=roofFixture(log);path=join(dir,'inspector.html');writeFileSync(path,renderInspector(buildInspector(readNDJSON(log),[f.plan],{body:f.body})));}
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({offline:true,viewport:{width:1280,height:900}}),page=await context.newPage();
 const errors=[],network=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('request',r=>{if(/^https?:/i.test(r.url()))network.push(r.url());});
 await context.route(/^https?:\/\//,r=>r.abort());
 await page.goto(pathToFileURL(resolve(path)).href);
 assert.equal(await page.title(),'Helper inspector');
 assert.equal(await page.locator('#counts').innerText(),'200 planned / 200 done / 0 pending / 0 failed');
 assert.equal(await page.locator('#map rect[fill="#41ba85"]').count(),200);
 await page.locator('#time').evaluate(n=>{n.value='0';n.dispatchEvent(new Event('input'));});
 assert.equal(await page.locator('#counts').innerText(),'no plan recorded');
 assert.equal(await page.locator('#map rect[fill="#41ba85"]').count(),0);
 await page.locator('#time').evaluate(n=>{n.value=n.max;n.dispatchEvent(new Event('input'));});
 await page.locator('#layer').selectOption('81');
 assert.equal(await page.locator('#map rect[fill="#41ba85"]').count(),200);
 assert.ok(await page.locator('#timeline li').count()>0);
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
 console.log(JSON.stringify({probe:'T-VIZ-inspector/browser',source:process.argv[2]?'external captured page':'authored wire regression fixture',planned:200,done:200,console_errors:0,page_errors:0,network_requests:0,time_slider:true,layer_81:true,mobile_no_overflow:true}));
}finally{if(browser)await browser.close();rmSync(dir,{recursive:true,force:true});}
