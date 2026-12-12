// Headless Chromium DOM check of the real Flightdeck Memory panel (tabs, collapsed skill rows, update log).
// Serves the real page + Sidecar projection over HTTP; no Minecraft stack required.
//   npm --prefix scripts/smoke-coglet ci && node scripts/smoke-coglet/memory-ui.mjs [screenshot.png]
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { Sidecar, createSidecarHandler } from '../../examples/aide-command-deck/sidecar.mjs';
import { sidecarHTML } from '../../examples/aide-command-deck/ui.mjs';
import { WorldMemory } from '../../connector/world-memory.mjs';
import { openDeck } from './dom.mjs';

const catalog = JSON.parse(readFileSync(new URL('../../coglets/minecraft-product/catalog.json', import.meta.url), 'utf8')).skills;
const sidecar = new Sidecar(); sidecar.pinThread('thread');
sidecar.memoryContext = { skills: catalog, worldMemory: new WorldMemory({ world: 'demo', owner: 'p_owner' }) };
sidecar.emit('state.update', { status: { body: 'h_a', connected: true }, bodies: [{ body: 'h_a', name: 'Oak', owner: { player: 'p_owner' } }],
  state: { body: 'h_a', data: { owner: { player: 'p_owner', snapshot: { pos: { x: 1, y: 64, z: 0 } } },
    memory: { profile: { preferences: [{ name: 'Palette', value: 'Oak' }], rules: ['Ask before demolition'] },
      skills: { learned: [{ id: 'fill_area', description: 'Fill a box', status: 'verified', verified_at: 1700000000000 }] } } } } });
sidecar.memoryContext.worldMemory.remember({ name: 'Home', fact: 'Owner plaza', at: { x: 1, y: 64, z: 2 } });
sidecar.emit('memory.timeline', { body: 'h_a', entries: [{ id: 't1', at: Date.now(), category: 'move', text: 'You walked 12 blocks east.', icon: '🚶', count: 1 }] });
sidecar.emit('chat.message', { id: 'm', thread: 'thread', body: 'h_a', role: 'user', text: 'Build a tower' });

const server = http.createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const handler = createSidecarHandler(sidecar, { html: sidecarHTML, origin });
server.on('request', (req, res) => handler(req, res));
const deck = await openDeck(origin);
try {
  const { page } = deck;
  await page.click('#memory-toggle'); await page.waitForSelector('#memory-tabs button');
  assert.equal(await page.isVisible('#memory-search'),false);
  assert.equal(await page.getAttribute('#memory-search-toggle','aria-expanded'),'false');
  await page.getByRole('button',{name:'Toggle memory search',exact:true}).click();
  assert.equal(await page.isVisible('#memory-search'),true);
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'toggle-open',text:'Search stays open',count:1}]});
  await page.waitForFunction(() => document.querySelector('#memory-timeline')?.textContent.includes('Search stays open'));
  assert.equal(await page.getAttribute('#memory-search-toggle','aria-expanded'),'true');
  await page.click('#memory-search-toggle');
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'toggle-closed',text:'Search stays closed',count:1}]});
  await page.waitForFunction(() => document.querySelector('#memory-timeline')?.textContent.includes('Search stays closed'));
  assert.equal(await page.isVisible('#memory-search'),false);
  assert.equal(await page.getAttribute('#memory-search-toggle','aria-expanded'),'false');
  const tabs = await page.$$eval('#memory-tabs button', b => b.map(n => ({ text: n.innerText.replace(/\s+/g, ' ').trim(), count: n.querySelector('.mem-count').innerText })));
  assert.deepEqual(tabs.map(t => t.text.replace(/\s*\d+$/, '').replace(/^\S+\s/, '')), ['Timeline', 'World & Builds', 'Skills', 'Profile', 'Minecraft KB', 'Updates']);
  assert.equal(tabs[2].count, String(catalog.length)); assert.ok(Number(tabs[5].count) >= 4);
  const colors = await page.$$eval('#memory-tabs .mem-count', n => n.map(x => getComputedStyle(x).color));
  assert.equal(new Set(colors).size, 6, 'each tab count pill has a distinct color: ' + colors);
  assert.ok(await page.isVisible('#memory-timeline')); assert.ok(!(await page.isVisible('#memory-skills')));
  await page.focus('#memory-tab-timeline'); await page.keyboard.press('ArrowRight');
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t1',at:Date.now(),text:'Updated observation',count:2}]});
  await page.waitForFunction(() => document.querySelector('#memory-timeline')?.textContent.includes('Updated observation'));
  assert.equal(await page.evaluate(() => document.activeElement.id),'memory-tab-world');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('#memory-tab-skills','aria-selected'),'true');
  const rows = await page.$$eval('#memory-skills details.skill-row', d => d.map(n => ({ open: n.open, h: n.getBoundingClientRect().height, op: n.querySelector('.op-pill').innerText, name: n.querySelector('b').innerText, badge: n.querySelector('.verify-badge').innerText })));
  assert.equal(rows.length, catalog.length); assert.ok(rows.every(r => !r.open && r.h < 40), 'collapsed one-line rows: ' + JSON.stringify(rows.map(r => r.h)));
  assert.ok(rows.some(r => r.op === 'mc.fill_area' && /verified/.test(r.badge)) && rows.some(r => r.op === 'mc.goto' && /installed/.test(r.badge)) && rows.some(r => r.op === 'mc.query'));
  assert.ok((await page.$$eval('#memory-skills .op-pill', n => new Set(n.map(x => getComputedStyle(x).color)).size)) >= 5, 'op pills are color-coded');
  await page.focus('#memory-skills details.skill-row[data-op=build] summary');
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t1',text:'Focus remains in skill',count:3}]});
  await page.waitForFunction(() => document.querySelector('#memory-timeline')?.textContent.includes('Focus remains in skill'));
  assert.equal(await page.evaluate(() => document.activeElement.parentElement.dataset.op),'build');
  await page.keyboard.press('Enter');
  const detail = await page.$eval('#memory-skills details.skill-row[open]', n => n.innerText);
  assert.match(detail, /Version\s+v1/); assert.match(detail, /Description/); assert.match(detail, /Args schema/); assert.match(detail, /Verification/);
  await page.click('#memory-tab-updates');
  const log = await page.$$eval('#memory-updates .update-row', n => n.map(x => x.innerText.replace(/\s+/g, ' ')));
  assert.ok(log.length >= 4); for (const c of ['memory/world', 'memory/skills', 'memory/profile', 'memory/timeline']) assert.ok(log.some(l => l.includes(c)), c);
  await page.click('#memory-tab-world'); await page.click('#memory-tab-profile');
  await page.click('#memory-profile details summary');
  assert.match(await page.$eval('#memory-profile', n => n.innerText), /Palette[\s\S]*Oak[\s\S]*Ask before demolition/);
  await page.click('#bus-toggle');
  for (const id of ['timeline','world','skills','profile','minecraft']) {
    await page.locator('#topology [aria-label="memory/' + id + '"]').click();
    assert.ok(await page.isVisible('#memory-' + id));
    assert.equal(await page.$eval('#memory-search', n => document.activeElement === n),true);
  }
  await page.click('#memory-tab-profile');
  await page.fill('#memory-search','oak');
  assert.equal(await page.locator('#memory-profile details:not([hidden])').count(),1);
  assert.match(await page.textContent('#memory-search-count'),/1 of 4 entries/);
  await page.selectOption('#memory-search-scope','all');
  for (const id of ['timeline','world','skills','profile','minecraft','updates']) assert.ok(await page.isVisible('#memory-' + id));
  await page.fill('#memory-search','furnace');
  assert.ok(await page.locator('#memory-minecraft details:not([hidden])').count());
  assert.equal(await page.locator('#memory-profile details:not([hidden])').count(),0);
  await page.fill('#memory-search','not-present-xyz');
  assert.match(await page.textContent('#memory-search-count'),/No matches/);
  await page.click('#memory-search-clear');
  assert.equal(await page.inputValue('#memory-search'),'');
  await page.selectOption('#memory-search-scope','active');
  const body = await page.$eval('#memory-body', n => n.innerText);
  assert.doesNotMatch(body, /\{"|\[object Object\]/); assert.equal(await page.$$eval('#memory-body pre', n => n.length), 0);
  assert.ok(await page.locator('#memory-body button[aria-label="Copy JSON"] svg').count());
  // Inserting a row before the focused skill must not redirect keyboard action.
  await page.click('#memory-tab-skills');
  await page.focus('[data-key="memskill:fill_area"] summary');
  sidecar.memoryContext.skills = [{id:'aaa_inserted',op:'mc.query',description:'Inserted skill',version:1},...catalog];
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t2',text:'Inserted skill',count:1}]});
  await page.waitForSelector('[data-key="memskill:aaa_inserted"]');
  assert.equal(await page.evaluate(() => document.activeElement.closest('details')?.dataset.key),'memskill:fill_area');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-key="memskill:fill_area"][open]').count(),1);
  sidecar.emit('bus',{publisher:'adapter',correlation_id:'bus-polish',event:{type:'mc.failed',from:'planner',to:'adapter',summary:'Placement refused',params:{reason:'Outside claim',args:{x:1},receipt:{status:'refused'}}}});
  await page.locator('#bus-waterfall > .bus-hop > button').first().click();
  const eventView = page.locator('#bus-waterfall .bus-inspection');
  assert.match(await eventView.innerText(),/Placement refused/);
  assert.match(await eventView.innerText(),/Outside claim/);
  assert.doesNotMatch(await eventView.innerText(),/bus-polish|correlation id|publisher/);
  assert.equal(await eventView.locator(':scope > dl > dt').filter({hasText:/^(id|type|time|data|event|params)$/}).count(),0);
  assert.equal(await eventView.locator('.bus-metadata').evaluate(n => n.open),false);
  await eventView.getByText('Raw metadata',{exact:true}).click();
  assert.match(await eventView.innerText(),/bus-polish/);
  await eventView.getByText('Raw metadata',{exact:true}).click();
  const copies = await page.$$eval('button[aria-label="Copy JSON"]', buttons => buttons.map(b => ({
    text:b.textContent.trim(),title:b.title,svg:!!b.querySelector('svg[aria-hidden=true]'),
    width:b.getBoundingClientRect().width,height:b.getBoundingClientRect().height,visible:!!b.getClientRects().length
  })));
  assert.ok(copies.length >= 6);
  for (const b of copies) {
    assert.equal(b.text,''); assert.equal(b.title,'Copy JSON'); assert.equal(b.svg,true);
    if (b.visible) { assert.equal(b.width,22); assert.equal(b.height,22); }
  }
  assert.equal(await page.locator('button').filter({hasText:/^Copy JSON$/}).count(),0);
  await page.evaluate(() => { window.copiedJSON = []; Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text => window.copiedJSON.push(JSON.parse(text))}}); });
  await page.click('#memory-copy');
  assert.equal(await page.getAttribute('#memory-copy','data-copy-state'),'success');
  assert.equal(await page.$eval('#memory-copy svg path', n => n.getAttribute('d')),'m5 12 4 4L19 6');
  assert.equal(await page.evaluate(() => window.copiedJSON.length),1);
  await page.waitForFunction(() => document.querySelector('#memory-copy').title === 'Copy JSON');
  assert.deepEqual(deck.pageErrors, []);
  if (process.argv[2]) { await page.click('#memory-tab-skills'); await page.$eval('#memory-skills details.skill-row[data-op=query] summary', n => n.click()); await page.locator('#memory-body').screenshot({ path: process.argv[2] }); }
  console.log('memory-ui ok', JSON.stringify({ tabs, rows: rows.length, updates: log.length }));
} finally { await deck.close(); server.close(); sidecar.close?.(); }
