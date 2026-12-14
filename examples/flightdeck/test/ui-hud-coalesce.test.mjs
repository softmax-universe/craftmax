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
  for (const [index,text] of ['🎙️ [->Oak] Build a unicorn.', '🎙️ [->Oak] ▌'].entries()) {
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

test('a filtered operation still separates HUD runs', async () => {
  const h = harness();
  await h.$('filter-hud').click();
  h.event('hud.update', {body:'h_a',text:'First'}, 1);
  h.event('action.start', {id:'place',body:'h_a',op:'mc.place'}, 2);
  h.event('hud.update', {body:'h_a',text:'Second'}, 3);
  assert.equal(pills(h).length, 2);
  assert.doesNotMatch(h.$('chat-list').textContent, /mc\.place/);
  await h.$('filter-ops').click();
  assert.equal(pills(h).length, 2);
  assert.match(h.$('chat-list').textContent, /mc\.place/);
});

test('a scoped-out helper still separates HUD runs', async () => {
  const h = harness();
  await h.$('filter-hud').click();
  h.event('hud.update', {body:'h_a',text:'First'}, 1);
  h.event('hud.update', {body:'h_b',text:'Other helper'}, 2);
  h.event('hud.update', {body:'h_a',text:'Second'}, 3);
  assert.equal(pills(h).length, 2);
  assert.doesNotMatch(h.$('chat-list').textContent, /Other helper/);
  await h.$('filter-scope').click();
  assert.equal(pills(h).length, 3);
});

test('builder steps stay separate across a filtered tool or another helper', async () => {
  const h = harness();
  await h.$('filter-ops').click();
  const publisher = 'factory/builder/task';
  h.event('action.start', {id:'a1',body:'h_a',op:'mc.place',publisher}, 1);
  h.event('action.start', {id:'query',body:'h_a',op:'mc.query',publisher}, 2);
  h.event('action.start', {id:'a2',body:'h_a',op:'mc.place',publisher}, 3);
  h.event('action.start', {id:'b1',body:'h_b',op:'mc.place',publisher}, 4);
  h.event('action.start', {id:'a3',body:'h_a',op:'mc.place',publisher}, 5);
  const chat = h.$('chat-list');
  assert.equal(chat.querySelectorAll('.receipt').length, 3);
  assert.equal(chat.querySelectorAll('.burst').length, 0);
  await h.$('filter-scope').click();
  assert.equal(chat.querySelectorAll('.receipt').length, 4);
  assert.equal(chat.querySelectorAll('.burst').length, 0);
});
test('literal concierge phrase is owner text, not a legacy routing suffix', () => {
  assert.equal(voiceHudLabel({state:'final', text:'Label it [Fast concierge]'}), '🎙️ Label it [Fast concierge]');
  assert.equal(voiceHudLabel({state:'final', text:'Label it [Fast concierge start] please'}), '🎙️ Label it [Fast concierge start] please');
});

test('multiline owner text is not confused with generated routing metadata', () => {
  assert.equal(voiceHudLabel({state:'final', text:'Use:\n[Fast concierge start] Hi'}), '🎙️ Use: [Fast concierge start] Hi');
});
