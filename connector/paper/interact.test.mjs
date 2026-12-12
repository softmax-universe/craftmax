// Owned disposable Paper integration. No inference or production server access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until,sleep} from '../../driver/conformance/fixture.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {Connector} from '../index.mjs';

const enabled=process.env.CRAFTMAX_INTERACT_PAPER==='1';
test('Paper modern interactions have native before/after and bounded releases', {skip:!enabled,timeout:90000},async t=>{
  const f=await fixture(t);
  assert.ok(f.data.capabilities.ops.includes('mc.interact'));
  f.c.close();await f.c.whenClosed();
  const c=new Connector({servers:[{id:'paper',...endpointConfig()}]});
  t.after(()=>c.stop());c.start();await until(()=>c.routes.has(f.body));
  const pos={x:2,y:78,z:0};
  const act=async(args={})=>{
    await sleep(150);
    const out=await c.act('mc.interact',f.body,{...pos,...args});
    assert.equal(out.source,'adapter',JSON.stringify(out));return out.result;
  };
  const isBlock=async(state,p=pos)=>/Test passed/.test(await f.r.run(`execute if block ${p.x} ${p.y} ${p.z} minecraft:${state}`));
  const set=state=>f.r.run(`setblock 2 78 0 minecraft:${state}`);
  // Dust beside the attached supporting stone must receive native neighbour
  // notifications on both activation and release, not just a changed lever bit.
  await f.r.run('setblock 3 77 0 redstone_wire');
  const dust=power=>isBlock(`redstone_wire[power=${power}]`,{x:3,y:77,z:0});
  await set('lever[face=floor,powered=false]');
  let r=await act();assert.equal(r.code,'interacted');
  assert.equal(r.evidence.action,'toggle');assert.equal(r.evidence.before.powered,false);assert.equal(r.evidence.after.powered,true);
  assert.equal(r.evidence.changed,1);assert.ok(await isBlock('lever[powered=true]'));await until(()=>dust(15));
  r=await act({action:'toggle'});assert.equal(r.evidence.after.powered,false);assert.ok(await isBlock('lever[powered=false]'));await until(()=>dust(0));
  const ticketCount=async()=>{
    const status=await f.r.run('helper status');
    const match=/tickets=(\d+)/.exec(status);
    assert.ok(match,status);return Number(match[1]);
  };
  const helperTickets=await ticketCount();assert.ok(helperTickets>0);
  for(const material of ['stone_button','oak_button']) {
    await set(`${material}[face=floor,powered=false]`);
    r=await act({action:'pulse'});assert.equal(r.status,'done');assert.equal(r.evidence.after.powered,true);
    assert.ok(await isBlock(`${material}[powered=true]`));await until(()=>dust(15));
    await until(()=>isBlock(`${material}[powered=false]`),4000);await until(()=>dust(0));
    // Vanilla can reset first; wait past our scheduled reset as well.
    await sleep(300);assert.equal(await ticketCount(),helperTickets);
  }
  await set('oak_button[face=floor,powered=false]');
  r=await act({action:'pulse'});assert.equal(r.status,'done',JSON.stringify(r));
  assert.match(await set('air'),/Changed the block/);
  assert.match(await set('oak_button[face=floor,powered=true]'),/Changed the block/);
  assert.ok(await isBlock('oak_button[powered=true]'));
  await sleep(2000);
  assert.ok(await isBlock('oak_button[powered=true]'),'old release must preserve the identical RCON replacement');
  assert.equal(await ticketCount(),helperTickets);
  // End the powered replacement scenario before observing a different circuit.
  await set('air');await sleep(300);
  await f.r.run('setblock 3 77 0 air');
  // An east-facing observer emits west through a solid block. Its output-side
  // neighbour notification must reach the dust beyond that block on both edges.
  await f.r.run('setblock 1 78 0 stone');
  await f.r.run('setblock 0 78 0 redstone_wire');
  const observerDust=power=>isBlock(`redstone_wire[power=${power}]`,{x:0,y:78,z:0});
  await set('observer[facing=east,powered=false]');
  // Placement itself can schedule a native observer pulse; wait for that to settle.
  await until(()=>isBlock('observer[powered=false]'));await sleep(200);
  assert.ok(await observerDust(0));
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));assert.equal(r.evidence.action,'ignite');
  assert.equal(r.evidence.before.powered,false);assert.equal(r.evidence.after.powered,true);
  assert.ok(await observerDust(15),'observer output must power dust through its solid neighbour');
  await until(()=>isBlock('observer[powered=false]'));await until(()=>observerDust(0));
  await f.r.run('setblock -1 78 0 observer[facing=east,powered=false]');
  await sleep(1000);
  await f.r.run('setblock -2 78 0 tnt');
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
  await sleep(1200);
  const dustChainTnt=await isBlock('tnt',{x:-2,y:78,z:0});
  await f.r.run('kill @e[type=minecraft:tnt]');
  assert.ok(dustChainTnt,'dust observer chain must preserve TNT');
  await f.r.run('fill -2 78 0 -1 78 0 air');
  await f.r.run('setblock 1 78 0 tnt');
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
  assert.ok(await isBlock('tnt',{x:1,y:78,z:0}),'observer activation must preserve output-side TNT');
  await until(()=>isBlock('observer[powered=false]'));
  assert.ok(await isBlock('tnt',{x:1,y:78,z:0}),'observer release must preserve output-side TNT');
  assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test failed/);
  await f.r.run('fill 0 78 0 1 78 0 air');
  await f.r.run('setblock 1 78 0 observer[facing=east,powered=false]');
  await sleep(1000);
  await f.r.run('setblock 0 78 0 tnt');
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
  await sleep(1200);
  const chainTnt=await isBlock('tnt',{x:0,y:78,z:0});
  const chainPrime=await f.r.run('execute if entity @e[type=minecraft:tnt]');
  await f.r.run('kill @e[type=minecraft:tnt]');
  assert.ok(chainTnt,'observer chain must preserve TNT');
  assert.match(chainPrime,/Test failed/);
  // A lamp transition can schedule an observing block after this write returns.
  await f.r.run('fill -1 78 0 1 78 0 air');
  await f.r.run('setblock 1 78 0 redstone_lamp[lit=false]');
  await f.r.run('setblock 0 78 0 observer[facing=east,powered=false]');
  await sleep(1200);
  await f.r.run('setblock -1 78 0 tnt');
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
  await sleep(1200);
  const lampTnt=await isBlock('tnt',{x:-1,y:78,z:0});
  const lampPrime=await f.r.run('execute if entity @e[type=minecraft:tnt]');
  await f.r.run('kill @e[type=minecraft:tnt]');
  assert.ok(lampTnt,'observer lamp chain must preserve TNT');
  assert.match(lampPrime,/Test failed/);
  // Ordinary world lamp changes still notify observers after the action ends.
  await f.r.run('setblock 1 79 0 redstone_block');
  await until(async()=>!await isBlock('tnt',{x:-1,y:78,z:0}));
  assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test passed/);
  await f.r.run('kill @e[type=minecraft:tnt]');
  await f.r.run('setblock 1 79 0 air');
  await f.r.run('fill -1 78 0 1 78 0 air');
  // Any native state commit can notify a second observer through shape fan-out.
  for(const material of ['copper_bulb','iron_trapdoor']) {
    await set('observer[facing=east,powered=false]');
    await f.r.run(`setblock 1 78 0 ${material}`);
    await f.r.run('setblock 0 78 0 observer[facing=east,powered=false]');
    await sleep(1500);await f.r.run('setblock -1 78 0 tnt');await sleep(500);
    assert.ok(await isBlock('tnt',{x:-1,y:78,z:0}),`${material} quiet baseline`);
    r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
    await sleep(1500);
    const safe=await isBlock('tnt',{x:-1,y:78,z:0});
    const prime=await f.r.run('execute if entity @e[type=minecraft:tnt]');
    await f.r.run('kill @e[type=minecraft:tnt]');
    assert.ok(safe,`${material} observer chain must preserve TNT`);assert.match(prime,/Test failed/);
    await set('redstone_block');
    await until(async()=>!await isBlock('tnt',{x:-1,y:78,z:0}));
    assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test passed/);
    await f.r.run('kill @e[type=minecraft:tnt]');
    await f.r.run('fill -1 78 0 2 78 0 air');
  }
  await set('observer[facing=east,powered=false]');await sleep(1000);
  // Torch inversion also schedules a delayed edge through a supporting solid.
  await f.r.run('setblock 1 78 0 stone');
  await f.r.run('setblock 0 78 0 redstone_wall_torch[facing=west,lit=true]');
  await f.r.run('setblock -1 78 0 observer[facing=east,powered=false]');
  await sleep(1500);
  await f.r.run('setblock -2 78 0 tnt');
  await sleep(1500);
  assert.ok(await isBlock('tnt',{x:-2,y:78,z:0}),'torch fixture must be quiet before action');
  assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test failed/);
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
  await sleep(1500);
  const torchTnt=await isBlock('tnt',{x:-2,y:78,z:0});
  const torchPrime=await f.r.run('execute if entity @e[type=minecraft:tnt]');
  await f.r.run('kill @e[type=minecraft:tnt]');
  assert.ok(torchTnt,'observer torch chain must preserve TNT');
  assert.match(torchPrime,/Test failed/);
  // Ordinary world power at the attachment must still invert the torch and
  // notify the second observer, outside the synchronous interaction stack.
  await f.r.run('setblock 1 78 0 redstone_block');
  await until(()=>isBlock('redstone_wall_torch[lit=false]',{x:0,y:78,z:0}));
  await until(async()=>!await isBlock('tnt',{x:-2,y:78,z:0}));
  assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test passed/);
  await f.r.run('kill @e[type=minecraft:tnt]');
  await f.r.run('setblock 1 79 0 air');
  await f.r.run('fill -2 78 0 1 78 0 air');
  // A delayed native edge outlives the synchronous observer write guard.
  // Keep this acceptance assertion: a direct-output pass is not TNT safety.
  await f.r.run('fill 0 78 0 1 78 0 air');
  await f.r.run('setblock 1 78 0 repeater[facing=east,delay=4,powered=false]');
  await sleep(1000);
  await f.r.run('setblock 0 78 0 tnt');
  r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
  await sleep(1200);
  const delayedTnt=await isBlock('tnt',{x:0,y:78,z:0});
  const delayedPrime=await f.r.run('execute if entity @e[type=minecraft:tnt]');
  await f.r.run('kill @e[type=minecraft:tnt]');
  assert.ok(delayedTnt,'observer ignition must preserve TNT behind a delayed repeater');
  assert.match(delayedPrime,/Test failed/);
  // The observer action has ended: ordinary native repeater physics must still
  // schedule and ignite TNT, rather than a pending pulse globally muting it.
  await f.r.run('setblock 2 78 0 redstone_block');
  await until(async()=>!await isBlock('tnt',{x:0,y:78,z:0}));
  assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test passed/);
  await f.r.run('kill @e[type=minecraft:tnt]');
  await f.r.run('fill 0 78 0 1 78 0 air');
  // A dispenser also schedules effects beyond the synchronous action guard.
  // Keep ammunition intact for observer writes, but preserve ordinary world power.
  for(const item of ['tnt','flint_and_steel']) {
    await set('observer[facing=east,powered=false]');await sleep(1000);
    await f.r.run('setblock 1 78 0 dispenser[facing=west]');
    await f.r.run(`item replace block 1 78 0 container.0 with minecraft:${item} 1`);
    r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
    await sleep(1200);
    assert.match(await f.r.run('data get block 1 78 0 Items[0].id'),new RegExp(`minecraft:${item}`));
    assert.ok(await isBlock('air',{x:0,y:78,z:0}),'observer must not dispatch delayed dispenser fire');
    assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test failed/);
    await f.r.run('setblock 2 78 0 redstone_block');
    if(item==='tnt') await until(async()=>/Test passed/.test(await f.r.run('execute if entity @e[type=minecraft:tnt]')));
    else await until(()=>isBlock('fire',{x:0,y:78,z:0}));
    await f.r.run('kill @e[type=minecraft:tnt]');
    await f.r.run('fill 0 78 0 1 78 0 air');
  }
  // Pistons enqueue native block events too: moving a redstone block can
  // prime TNT after the synchronous observer write has returned.
  for(const material of ['piston','sticky_piston']) {
    await f.r.run('fill 0 78 -2 2 78 0 air');
    await set('observer[facing=east,powered=false]');await sleep(1200);
    await f.r.run(`setblock 1 78 0 ${material}[facing=north,extended=false]`);
    await f.r.run('setblock 1 78 -1 redstone_block');await sleep(400);
    await f.r.run('setblock 0 78 -2 tnt');
    r=await act({action:'ignite'});assert.equal(r.status,'done',JSON.stringify(r));
    await sleep(700);
    assert.ok(await isBlock('tnt',{x:0,y:78,z:-2}),'observer piston chain must preserve TNT');
    assert.ok(await isBlock(`${material}[extended=false]`,{x:1,y:78,z:0}));
    assert.ok(await isBlock('redstone_block',{x:1,y:78,z:-1}));
    assert.match(await f.r.run('execute if entity @e[type=minecraft:tnt]'),/Test failed/);
    await f.r.run('setblock 2 78 0 redstone_block');
    await until(async()=>/Test passed/.test(await f.r.run('execute if entity @e[type=minecraft:tnt]')));
    await f.r.run('kill @e[type=minecraft:tnt]');
    await f.r.run('fill 0 78 -2 2 78 0 air');
  }
  for(const material of ['iron_door','iron_trapdoor']) {
    await set(`${material}[open=false]`);
    r=await act();assert.equal(r.code,'unsupported',JSON.stringify(r));
    assert.ok(await isBlock(`${material}[open=false]`));
  }
  for(const material of ['oak_trapdoor','oak_fence_gate']) {
    await set(`${material}[open=false]`);r=await act();assert.equal(r.status,'done');
    assert.equal(r.evidence.before.open,false);assert.equal(r.evidence.after.open,true);assert.ok(await isBlock(`${material}[open=true]`));
  }
  // Both halves must be authorized and protected; native physics may synchronize them.
  await f.r.run('setblock 2 79 0 air');
  await set('oak_door[half=lower,open=false]');await f.r.run('setblock 2 79 0 oak_door[half=upper,open=false]');
  r=await act();assert.equal(r.status,'done',JSON.stringify(r));
  assert.ok(await isBlock('oak_door[half=lower,open=true]'));
  assert.ok(await isBlock('oak_door[half=upper,open=true]',{...pos,y:79}));
  await f.r.run('setblock 2 79 0 air');
  // Equal rear/side inputs: compare emits 15, subtract emits 0. Keep both
  // inputs fixed across toggles so unrelated physics cannot mask stale output.
  await f.r.run('setblock 3 77 0 stone');
  await f.r.run('fill 1 78 -2 4 78 2 air');
  await f.r.run('fill 1 77 -2 4 77 2 stone');
  for(const material of ['comparator','repeater']) {
    await set(`${material}[facing=north,powered=false]`);
    r=await act({action:'pulse'});
    assert.equal(r.status,'rejected',JSON.stringify(r));assert.equal(r.code,'unsupported');
    assert.deepEqual(r.evidence??{},{});
    assert.ok(await isBlock(`${material}[facing=north,powered=false]`));
  }
  await f.r.run('setblock 2 78 1 redstone_wire');
  await set('comparator[facing=north,mode=compare,powered=false]');
  await f.r.run('setblock 2 78 -1 redstone_block');
  await f.r.run('setblock 3 78 0 redstone_block');
  const output=power=>isBlock(`redstone_wire[power=${power}]`,{x:2,y:78,z:1});
  await until(()=>output(15));
  r=await act();assert.equal(r.status,'done',JSON.stringify(r));
  assert.ok(await isBlock('comparator[mode=subtract,powered=false]'));
  await until(()=>output(0));
  r=await act();assert.equal(r.status,'done',JSON.stringify(r));
  assert.ok(await isBlock('comparator[mode=compare,powered=true]'));
  await until(()=>output(15));
  await f.r.run('fill 1 78 -2 4 78 2 air');
  for(const [initial,expected] of [
    ['repeater[delay=4]','repeater[delay=1]'],['note_block[note=0]','note_block[note=1]']]) {
    await set(initial);r=await act();assert.equal(r.status,'done',JSON.stringify(r));assert.ok(await isBlock(expected));
    assert.notEqual(r.evidence.before.state,r.evidence.after.state);
  }
  await set('tnt');r=await act({action:'ignite'});assert.equal(r.status,'rejected');assert.equal(r.code,'unsupported');assert.ok(await isBlock('tnt'));
  r=await act({x:200});assert.equal(r.status,'rejected');assert.equal(r.code,'not_in_claim');
  // An occluding wall denies even a nearby redstone target.
  await f.r.run('fill 1 78 -2 1 84 2 stone');
  const hidden={x:0,y:78,z:0};
  await f.r.run('setblock 0 78 0 lever[face=floor,powered=false]');
  // The reference idle controller restores its hover pose; place the target behind
  // the wall instead of trying to teleport the helper against that controller.
  r=await act(hidden);assert.equal(r.status,'rejected',JSON.stringify(r));assert.equal(r.code,'out_of_reach');assert.ok(await isBlock('lever[powered=false]',hidden));
  assert.deepEqual(c.health().filter(s=>s.ready).map(s=>s.id),['paper']);
});