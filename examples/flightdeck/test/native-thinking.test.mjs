import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeThinking} from '../native-thinking.mjs';
import {createHudSync} from '../hud.mjs';
const tick=()=>new Promise(setImmediate);

test('turn start, overlapping Fast/Slow handoff, completion, error and Stop own thinking',async()=>{
  const calls=[],presence=[];
  let selected='h_pip';
  const thinking=nativeThinking({hudFor:body=>({thinking:active=>calls.push([body,active])}),
    sidecar:{view:{presence:{mood:'idle'}},emit:(_type,p)=>presence.push(p)},selected:()=>selected,refresh(){}});
  const fast=thinking.begin('h_pip');assert.deepEqual(calls,[['h_pip',true]]);
  const slow=thinking.begin('h_pip');fast();thinking.project();
  assert.equal(presence.at(-1).mood,'thinking');assert.equal(calls.length,1);
  slow();assert.deepEqual(calls.at(-1),['h_pip',false]);
  await assert.rejects(thinking.run('h_pip',()=>{throw Error('failed');}),/failed/);
  assert.deepEqual(calls.at(-1),['h_pip',false]);
  const stale=thinking.begin('h_pip');thinking.clear('h_pip');
  const fresh=thinking.begin('h_pip');stale();assert.deepEqual(calls.at(-1),['h_pip',true]);
  thinking.hide('h_pip');assert.deepEqual(calls.at(-1),['h_pip',false]);
  assert.equal(thinking.active('h_pip'),true);
  thinking.resume('h_pip');assert.deepEqual(calls.at(-1),['h_pip',true]);
  fresh();assert.deepEqual(calls.at(-1),['h_pip',false]);
  thinking.begin('h_pip');thinking.close();assert.deepEqual(calls.at(-1),['h_pip',false]);
});

test('HUD clears overhead mood on helper switch and teardown, independently of voice',async()=>{
  const commands=[];
  const hud=createHudSync({body:'h_pip',send:async c=>commands.push(c)});
  await hud.thinking(true);hud.retarget('h_dot');await tick();
  assert.ok(commands.includes('helper mood h_pip --mood idle clear'));
  await hud.thinking(true);await hud.close();
  assert.ok(commands.includes('helper mood h_dot --mood idle clear'));
  assert.ok(commands.filter(c=>c.startsWith('helper hud')).every(c=>c.endsWith(' clear')));
});
