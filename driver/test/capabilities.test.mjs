import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodyProfile, arrivalTarget, bareHandDrop } from '../conformance/capabilities.mjs';
import { validateEvent, validateResult } from '../src/schema.mjs';
const example = name => JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/${name}.json`,import.meta.url)));
const allay = example('event.body.appeared').message.params.data;
const player = example('event.body.appeared.player').message.params.data;

test('legacy reference capability declaration remains unchanged and usable', () => {
  assert.equal(allay.capabilities.bare_hand_drops, undefined);
  assert.deepEqual(bodyProfile(allay), {moves:'fly', stacks:1, drops:'block'});
});
test('player capabilities are honest walk, full inventory and explicit vanilla loot', () => {
  assert.deepEqual(bodyProfile(player), {moves:'walk', stacks:36, drops:'vanilla'});
});
for (const [data,y] of [[allay,82],[player,78]]) test(`${data.kind} arrival uses its declared movement`, () => {
  assert.deepEqual(arrivalTarget(data,{x:15,y:78,z:0},82), {x:15,y,z:0});
});
for (const data of [allay,player]) test(`${data.kind} bare-hand drop expectations preserve its declared rules`, () => {
  for (const block of ['dirt','stone','netherrack']) {
    const id=`minecraft:${block}`;
    assert.deepEqual(bareHandDrop(data,id), data===allay || block==='dirt' ? {item:id,count:1} : null);
  }
  assert.throws(()=>bareHandDrop(data,'minecraft:diamond_ore'), /no conformance drop expectation/);
});
test('unknown and missing capabilities fail rather than silently skipping scenarios', () => {
  const change = c => ({...player,capabilities:{...player.capabilities,...c}});
  for(const c of [{moves:'teleport'},{inventory_stacks:0},{inventory_stacks:65},{inventory_stacks:1.5},{bare_hand_drops:undefined},{bare_hand_drops:'creative'}]) {
    assert.throws(()=>bodyProfile(change(c)));
  }
});
test('new player and multi-stack messages validate alongside legacy single-stack messages', () => {
  for(const name of ['event.body.appeared','event.body.appeared.player','event.mc.state.idle','event.mc.state.multi-stack','event.mc.state.player-full']) {
    const m=example(name).message;
    assert.deepEqual(validateEvent(m.method,m.params), {ok:true,errors:[]}, name);
  }
  const m=example('result.done.mc.query.multi-stack').message;
  assert.equal(validateResult('mc.query',m.result).ok,true);
});
