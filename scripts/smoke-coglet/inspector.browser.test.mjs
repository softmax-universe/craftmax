// Real DOM/SSE inspector regression: transient failure -> success, compact summary and disclosure custody.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Sidecar, createSidecarHandler } from '../../examples/aide-command-deck/sidecar.mjs';
import { sidecarHTML } from '../../examples/aide-command-deck/ui.mjs';
import { openDeck } from './dom.mjs';
import { inspectorSummary } from './regressions.mjs';

test('compact inspector, red transient failure, recovered health and retained disclosure over SSE', async () => {
  const sidecar = new Sidecar();
  sidecar.emit('state.update',{status:{body:'h_a',connected:true,mode:'coglet'},bodies:[{body:'h_a',name:'Pip'}]});
  const coglet = (health,calls) => ({name:'fast',class:'Interface',health,status:health === 'healthy' ? 'ready' : 'failed',calls,errors:1,p95_ms:42,
    internal:{state:{health,calls,errors:1,last_ms:12,last_error:'transient test error'},
      inbox:[{at:Date.now(),from:'product',kind:'action',summary:'move',ms:12}],outbox:[{at:Date.now(),to:'product',kind:'receipt',summary:'done',ms:42}]}});
  sidecar.emit('coglet.status',coglet('failed',1));
  const server = http.createServer(); await new Promise(r => server.listen(0,'127.0.0.1',r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const handler = createSidecarHandler(sidecar,{html:sidecarHTML,origin}); server.on('request',(q,s) => handler(q,s));
  let deck;
  try {
    deck = await openDeck(origin); const { page } = deck;
    await page.click('#bus-toggle');
    await page.locator('#topology .topology-node[aria-label="fast"]').click();
    await inspectorSummary(page);
    const status = page.locator('#coglet-inspector .coglet-status');
    assert.equal(await status.getAttribute('data-health'),'error');
    assert.equal(await status.evaluate(n => getComputedStyle(n).color),'rgb(255, 101, 119)', 'unhealthy pill is red');
    assert.match(await page.locator('.coglet-errors').getAttribute('title'),/transient test error/);
    await page.locator('.coglet-recent summary').click();
    sidecar.emit('coglet.status',coglet('healthy',2));
    await page.waitForFunction(() => document.querySelector('.coglet-status')?.dataset.health === 'healthy');
    assert.equal(await page.locator('.coglet-recent').evaluate(n => n.open),true,'open Recent messages survives update');
    assert.equal(await page.locator('#bus-toggle').getAttribute('data-health'),'healthy');
    assert.equal(await page.locator('#coglet-inspector .coglet-summary').count(),1);
    assert.deepEqual(deck.pageErrors,[]);
  } finally { await deck?.close(); await new Promise(r => server.close(r)); sidecar.close?.(); }
});
