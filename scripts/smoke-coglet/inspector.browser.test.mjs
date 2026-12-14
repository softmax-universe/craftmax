// Real DOM/SSE inspector regression: transient failure -> success, compact summary and disclosure custody.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Sidecar, createSidecarHandler } from '../../examples/flightdeck/sidecar.mjs';
import { sidecarHTML } from '../../examples/flightdeck/ui.mjs';
import { openDeck } from './dom.mjs';
import { inspectorSummary } from './regressions.mjs';

test('compact inspector, red transient failure, recovered health and retained disclosure over SSE', async () => {
  const sidecar = new Sidecar();
  sidecar.emit('state.update',{status:{body:'h_a',connected:true,mode:'coglet'},bodies:[{body:'h_a',name:'Pip'}]});
  const coglet = (health,calls) => ({name:'fast',class:'Interface',health,status:health === 'healthy' ? 'ready' : 'failed',calls,errors:1,p95_ms:42,
    internal:{state:{health,calls,errors:1,last_ms:12,last_error:'transient test error'},
      inbox:[{at:Date.now(),from:'product',kind:'action',summary:'move',ms:12}],outbox:[{at:Date.now(),to:'product',kind:'receipt',summary:'done',ms:42}]}});
  sidecar.emit('coglet.status',coglet('failed',1));
  sidecar.emit('native.context',{body:'h_a',slow_loop:{prompt_xray:{layers:[
    {id:'L1',title:'Standing policy',content:'Use Pip receipts <b>literally</b>'},
  ]}}});
  sidecar.emit('native.context',{...sidecar.snapshot().native,factory:{tasks:[
    {id:'patch',title:'Patch for Pip',status:'queued'},
  ],patches:{audit:[{actor:'factory',event:'proposed',patch:'p1',detail:'Pip audit evidence'}]}}});
  const publishWork = status => sidecar.emit('task.update',{body:'h_a',tasks:[
    {id:'work',title:'Work for Pip',status:'running',depends_on:['base']},
    {id:'base',title:'Base',status},
  ],goals:[]});
  publishWork('pending');
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t1',text:'Pip timeline evidence'}]});
  sidecar.emit('bus',{publisher:'fast',event:{type:'mc.goto',params:{correlation_id:'pip-receipt'}}});
  const server = http.createServer(); await new Promise(r => server.listen(0,'127.0.0.1',r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const handler = createSidecarHandler(sidecar,{html:sidecarHTML,origin}); server.on('request',(q,s) => handler(q,s));
  let deck;
  try {
    deck = await openDeck(origin); const { page } = deck;
    await page.click('#build-toggle');
    await page.locator('#work-body').evaluate(n => { n.open = true; });
    await page.locator('#developer-details').evaluate(n => { n.open = true; });
    const policy = page.locator('#native-prompts details[data-key="slow:L1"]');
    await policy.locator('summary').click();
    assert.match(await policy.innerText(),/Use Pip receipts <b>literally<\/b>/);
    assert.equal(await policy.locator('b').count(),0);
    await page.click('#bus-toggle');
    const node = page.locator('[data-focus-key="coglet:fast"]');
    await node.focus();
    await page.keyboard.press('Enter');
    assert.equal(await node.getAttribute('aria-pressed'),'true');
    assert.equal(await node.evaluate(n=>n===document.activeElement),true);
    await inspectorSummary(page);
    const status = page.locator('.fd-coglet-inspector .fd-coglet-line');
    assert.equal(await status.getAttribute('data-health'),'error');
    assert.equal(await status.evaluate(n => getComputedStyle(n).color),'rgb(255, 101, 119)', 'unhealthy pill is red');
    const details = page.locator('.fd-coglet-inspector details');
    await details.locator('summary').click();
    assert.match(await details.innerText(),/transient test error/);
    sidecar.emit('coglet.status',coglet('healthy',2));
    await page.waitForFunction(() => document.querySelector('.fd-coglet-line')?.dataset.health === 'healthy');
    assert.equal(await details.evaluate(n => n.open),true,'open All fields survives update');
    assert.equal(await page.locator('#bus-toggle').getAttribute('data-health'),'error','unavailable Memory keeps the rack unhealthy');
    assert.equal(await page.locator('[data-focus-key="coglet:memory/profile"]').getAttribute('data-health'),'error');
    assert.equal(await page.locator('.fd-coglet-inspector .fd-coglet-line').count(),1);
    const rendered = [
      ['#shared-work [data-panel="work"] .fd-body [data-key="work:work"]','Work for Pip'],
      ['#shared-factory [data-panel="factory"] .fd-body [data-key="factory:patch"]','Patch for Pip'],
      ['#shared-factory [data-panel="factory"] .fd-body [data-key="factory:Audit trail:0"]','Pip audit evidence'],
      ['#shared-memory [data-panel="memory"] #memory-timeline [data-memory-entry]','Pip timeline evidence'],
      ['#shared-inspector [data-panel="bus"] .fd-events details','pip-receipt'],
    ];
    for (const [selector,value] of rendered) {
      assert.equal(await page.locator(selector).count(),1);
      assert.ok((await page.locator(selector).textContent()).includes(value),value);
    }
    await page.click('#build-toggle');
    await page.locator('#work-body').evaluate(n => { n.open = true; });
    await page.locator('#developer-details').evaluate(n => { n.open = true; });
    const work = page.locator(rendered[0][0]);
    await work.locator('summary').click();
    const dependency = work.getByRole('button',{name:'Requires Base'});
    await dependency.focus();
    assert.equal(await dependency.evaluate(n => n === document.activeElement),true);
    publishWork('done');
    const base = page.locator('#shared-work [data-key="work:base"]');
    await page.waitForFunction(() => document.querySelector('#shared-work [data-key="work:base"]').textContent.includes('done'));
    assert.equal(await work.evaluate(n => n.open),true);
    assert.equal(await dependency.evaluate(n => n === document.activeElement),true);
    await page.keyboard.press('Enter');
    assert.equal(await base.evaluate(n => n.open && n.firstChild === document.activeElement),true);
    await page.click('#bus-toggle');
    const asset = await page.request.get(origin + '/flightdeck-inspector/index.mjs');
    assert.equal(asset.ok(),true);
    assert.match(asset.headers()['content-type'],/^text\/javascript/);
    const foreign = await page.request.get(origin + '/flightdeck-inspector/index.mjs',{headers:{origin:'https://foreign.invalid'}});
    assert.equal(foreign.ok(),false);
    sidecar.emit('state.update',{status:{body:'h_b'},bodies:[{body:'h_b',name:'Dot'}]});
    await page.waitForFunction(() => document.querySelector('[data-focus-key="coglet:fast"]')?.getAttribute('aria-pressed') === 'false');
    assert.equal(await details.count(),0,'switching helpers clears the old Inspector selection');
    for (const [selector] of rendered) assert.equal(await page.locator(selector).count(),0,selector);
    sidecar.emit('task.update',{body:'h_a',tasks:[{id:'work',title:'Late Pip work',status:'running'}],goals:[]});
    sidecar.emit('bus',{publisher:'fast',event:{type:'mc.goto',params:{body:'h_a',correlation_id:'late-pip'}}});
    assert.doesNotMatch(await page.locator('#shared-work').textContent(),/Late Pip work/);
    assert.doesNotMatch(await page.locator('#bus-waterfall').textContent(),/late-pip/);
    await node.click();
    assert.equal(await details.evaluate(n=>n.open),false,'new scope starts with fresh disclosure');
    await page.click('#build-toggle');
    await page.locator('#work-body').evaluate(n => { n.open = true; });
    await page.locator('#developer-details').evaluate(n => { n.open = true; });
    assert.doesNotMatch(await policy.textContent(),/Use Pip receipts/);
    sidecar.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',name:'Pip'}]});
    await page.waitForFunction(() => document.querySelector('#roster button[aria-pressed=true]')?.textContent.includes('Pip'));
    assert.doesNotMatch(await policy.textContent(),/Use Pip receipts/,'returning to Pip requires a fresh prompt observation');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#native-prompts [data-panel="slow"]').waitFor({state:'attached'});
    assert.doesNotMatch(await policy.textContent(),/Use Pip receipts/);
    assert.doesNotMatch(await page.locator('#shared-work').textContent(),/Work for Pip|Late Pip work/);
    assert.doesNotMatch(await page.locator('#shared-factory').textContent(),/Patch for Pip|Pip audit evidence/);
    assert.doesNotMatch(await page.locator('#bus-waterfall').textContent(),/pip-receipt|late-pip/);
    // Pip's persisted, body-qualified timeline is legitimate when Pip is selected again.
    assert.match(await page.locator('#memory-timeline').textContent(),/Pip timeline evidence/);
    sidecar.emit('native.context',{body:'h_a',slow_loop:{prompt_xray:{layers:[
      {id:'L1',title:'Standing policy',content:'Fresh Pip receipts'},
    ]}}});
    await page.waitForFunction(() => document.querySelector('#native-prompts details[data-key="slow:L1"]')?.textContent.includes('Fresh Pip receipts'));
    assert.deepEqual(deck.pageErrors,[]);
  } finally { await deck?.close(); await new Promise(r => server.close(r)); sidecar.close?.(); }
});
