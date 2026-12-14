// Headless Chromium DOM check of the real Flightdeck Memory panel (tabs, collapsed skill rows, update log).
// Serves the real page + Sidecar projection over HTTP; no Minecraft stack required.
//   npm --prefix scripts/smoke-coglet ci && node scripts/smoke-coglet/memory-ui.mjs [screenshot.png]
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { Sidecar, createSidecarHandler } from '../../examples/flightdeck/sidecar.mjs';
import { sidecarHTML } from '../../examples/flightdeck/ui.mjs';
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
  const tabs = await page.$$eval('#memory-tabs button', b => b.map(n => ({ text: n.innerText.replace(/\s+/g, ' ').trim(), count: n.querySelector('.mem-count').innerText })));
  assert.deepEqual(tabs.map(t => t.text.replace(/\s*\d+$/, '')), ['Timeline', 'World & Builds', 'Skills', 'Profile', 'Updates']);
  assert.equal(tabs[2].count, String(catalog.length)); assert.ok(Number(tabs[4].count) >= 4);
  const colors = await page.$$eval('#memory-tabs .mem-count', n => n.map(x => getComputedStyle(x).color));
  assert.equal(new Set(colors).size, 5, 'each tab count pill has a distinct color: ' + colors);
  assert.ok(await page.isVisible('#memory-timeline')); assert.ok(!(await page.isVisible('#memory-skills')));
  await page.focus('#memory-tab-timeline'); await page.keyboard.press('ArrowRight');
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t1',at:Date.now(),text:'Updated observation',count:2}]});
  await page.waitForFunction(() => document.querySelector('#memory-timeline')?.textContent.includes('Updated observation'));
  assert.equal(await page.evaluate(() => document.activeElement.id),'memory-tab-world');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('#memory-tab-skills','aria-selected'),'true');
  const rows = await page.$$eval('#memory-skills details.skill-row', d => d.map(n => ({ open: n.open, h: n.getBoundingClientRect().height, text: n.querySelector('summary').innerText })));
  assert.equal(rows.length, catalog.length); assert.ok(rows.every(r => !r.open && r.h < 40), 'collapsed one-line rows: ' + JSON.stringify(rows.map(r => r.h)));
  assert.ok(rows.some(r => /Verified/.test(r.text)) && rows.some(r => /Installed, not execution-verified/.test(r.text)), JSON.stringify(rows));
  assert.ok(rows.every(r => !/args_json|\bid:|\bcoglet:/.test(r.text)), 'narration hides technical fields');
  await page.focus('#memory-skills details.skill-row[data-op=build] summary');
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t1',text:'Focus remains in skill',count:3}]});
  await page.waitForFunction(() => document.querySelector('#memory-timeline')?.textContent.includes('Focus remains in skill'));
  assert.equal(await page.evaluate(() => document.activeElement.parentElement.dataset.op),'build');
  await page.keyboard.press('Enter');
  const detail = await page.$eval('#memory-skills details.skill-row[open]', n => n.innerText);
  assert.match(detail, /version\s+v1/); assert.match(detail, /description/); assert.match(detail, /args schema/); assert.match(detail, /verification/);
  await page.click('#memory-tab-updates');
  const log = await page.$$eval('#memory-updates [data-memory-entry]', n => n.map(x => x.innerText.replace(/\s+/g, ' ')));
  assert.ok(log.length >= 4);
  assert.ok(log.every(l => !/memory\/|\bid:|\bat:|\bcoglet:|\bkind:/.test(l)), 'collapsed updates hide technical metadata: ' + JSON.stringify(log));
  assert.ok(await page.locator('#memory-updates details:not([open])').count());
  await page.locator('#memory-updates details summary').first().click();
  assert.match(await page.locator('#memory-updates details[open]').innerText(), /coglet/);
  await page.click('#memory-tab-world'); await page.click('#memory-tab-profile');
  await page.locator('#memory-profile details summary').filter({hasText:'Palette'}).click();
  await page.locator('#memory-profile details summary').filter({hasText:'Ask before demolition'}).click();
  assert.match(await page.$eval('#memory-profile', n => n.innerText), /Palette[\s\S]*Oak[\s\S]*Ask before demolition/);
  for (const id of ['timeline','world','skills','profile','minecraft']) {
    // Inspecting a coglet selects Memory; return to its parent tab each time.
    await page.click('#bus-toggle');
    await page.locator('#shared-inspector [data-focus-key="coglet:memory/' + id + '"]').click();
    assert.ok(await page.isVisible('#memory-' + id));
    const focus = id === 'minecraft' ? '#kb-query' : '#memory-search';
    assert.equal(await page.$eval(focus, n => document.activeElement === n),true);
  }
  await page.click('#memory-tab-profile');
  await page.fill('#memory-search','oak');
  assert.equal(await page.locator('#memory-profile details:not([hidden])').count(),1);
  assert.match(await page.textContent('#memory-search-count'),/1 of 4 entries/);
  await page.selectOption('#memory-search-scope','all');
  for (const id of ['timeline','world','skills','profile','updates']) assert.equal(await page.$eval('#memory-' + id,n=>n.hidden),false);
  await page.fill('#memory-search','fill_area');
  assert.ok(await page.locator('#memory-skills details:not([hidden])').count());
  await page.fill('#kb-query','furnace');
  await page.click('#kb-search');
  await page.locator('#kb-results button').first().waitFor();
  assert.match(await page.locator('#kb-results').innerText(),/furnace/i);
  assert.equal(await page.locator('#memory-profile details:not([hidden])').count(),0);
  await page.fill('#memory-search','not-present-xyz');
  assert.match(await page.textContent('#memory-search-count'),/No matches/);
  await page.click('#memory-search-clear');
  assert.equal(await page.inputValue('#memory-search'),'');
  await page.selectOption('#memory-search-scope','active');
  const body = await page.$eval('#memory-body', n => n.innerText);
  assert.doesNotMatch(body, /\{"|\[object Object\]/); assert.equal(await page.$$eval('#memory-body pre', n => n.length), 0);
  assert.equal(await page.locator('#memory-body .fd-copy').count(), 0);
  assert.equal(await page.getByRole('button', {name:/Copy Memory JSON|Copy selected section/}).count(), 0);
  // Inserting a row before the focused skill must not redirect keyboard action.
  await page.click('#memory-tab-skills');
  await page.focus('[data-key="memory:Skills:known:fill_area"] summary');
  sidecar.memoryContext.skills = [{id:'aaa_inserted',op:'mc.query',description:'Inserted skill',version:1},...catalog];
  sidecar.emit('memory.timeline',{body:'h_a',entries:[{id:'t2',text:'Inserted skill',count:1}]});
  await page.waitForSelector('[data-key="memory:Skills:known:aaa_inserted"]');
  assert.equal(await page.evaluate(() => document.activeElement.closest('details')?.dataset.key),'memory:Skills:known:fill_area');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-key="memory:Skills:known:fill_area"][open]').count(),1);
  assert.deepEqual(deck.pageErrors, []);
  if (process.argv[2]) { await page.click('#memory-tab-skills'); await page.$eval('#memory-skills details.skill-row[data-op=query] summary', n => n.click()); await page.locator('#memory-body').screenshot({ path: process.argv[2] }); }
  console.log('memory-ui ok', JSON.stringify({ tabs, rows: rows.length, updates: log.length }));
} finally { await deck.close(); server.close(); sidecar.close?.(); }
