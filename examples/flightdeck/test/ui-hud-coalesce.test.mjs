import assert from 'node:assert/strict';
import { test } from 'node:test';
import { harness, now } from './ui-harness.mjs';
import { voiceHudLabel } from '../hud.mjs';

const pills = h => h.$('chat-list').children.filter(n => n.className === 'hud-chip');
test('consecutive HUD ticks update the same DOM row, retaining chat boundaries', async () => {
  const h = harness();
  await h.$('filter-hud').click();
  h.event('hud.update', { body:'h_a', text:'Revising plan…' }, 1);
  const row = pills(h)[0];
  for (const [index,text] of ['🎙️ [->Oak] Build a unicorn.', '🎙️ [->Oak] Build a unicorn.\n[Fast concierge start] private', '🎙️ [->Oak] ▌'].entries()) {
    h.event('hud.update', { body:'h_a', text }, index + 2);
    assert.equal(pills(h).length, 1);
    assert.equal(pills(h)[0], row, 'in-place DOM update');
    assert.ok(!row.textContent.includes('[Fast concierge'));
  }
  assert.ok(row.textContent.includes('▌'));
  h.event('chat.message', { id:'reply', body:'h_a', role:'assistant', text:'On it!', at:now + 5 }, 5);
  h.event('hud.update', { body:'h_a', text:'Another turn' }, 6);
  assert.equal(pills(h).length, 2);
  h.event('hud.update', { body:'h_a', text:'Another turn' }, 7);
  assert.equal(pills(h).length, 2);
});

test('clear ends a HUD run without rendering a clear chip', async () => {
  const h = harness(); await h.$('filter-hud').click();
  h.event('hud.update', {body:'h_a',text:'First'}, 1);
  h.event('hud.update', {body:'h_a',text:'clear'}, 2);
  h.event('hud.update', {body:'h_a',text:'Second'}, 3);
  assert.equal(pills(h).length, 2);
  assert.ok(!h.$('chat-list').textContent.includes('clear'));
  h.event('hud.update', {body:'h_a',text:'Label it [Fast concierge]'}, 4);
  assert.ok(pills(h)[1].textContent.includes('[Fast concierge]'));
});
test('literal concierge phrase is owner text, not a legacy routing suffix', () => {
  assert.equal(voiceHudLabel({state:'final', text:'Label it [Fast concierge]'}), '🎙️ Label it [Fast concierge]');
  assert.equal(voiceHudLabel({state:'final', text:'Label it [Fast concierge start] please'}), '🎙️ Label it [Fast concierge start] please');
});

test('HUD projection strips legacy handoff metadata before truncation', () => {
  assert.equal(voiceHudLabel({state:'final', text:'Build.\n[Fast concierge start] private Context hint: secret'}), '🎙️ Build.');
});
