// Opted-in real pinned player eating proof on an owned disposable loopback server.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { Connector } from '../src/client.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
import { createPlayerLifecycle } from '../../client-adapter/player.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
if (process.env.CRAFTMAX_CLIENT_SURVIVAL !== 'yes' || process.env.MC_HOST !== '127.0.0.1') throw new Error('owned disposable loopback fixture required');
const until = async fn => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('native observation did not converge'); };
let rcon, observer, lifecycle, endpoint, client;
try {
  const upstream = await loadUpstream(process.env.COWORLD_DIR);
  rcon = await Rcon.connect({ host: '127.0.0.1', port: +process.env.RCON_PORT, password: process.env.RCON_PASSWORD });
  observer = await joinOwner({ port: +process.env.MC_PORT, username: 'EatOwner' });
  await rcon.run('gamerule naturalRegeneration false'); await rcon.run('difficulty normal');
  await rcon.run('gamemode creative EatOwner');
  const events = { dead: false, drain: () => [], snapshot: () => ({ events: [], chat: [] }) };
  let policy = true, nativeBot;
  lifecycle = await createPlayerLifecycle({
    connection: { host: '127.0.0.1', port: +process.env.MC_PORT, username: 'EatProof' },
    ownerUuid: observer.bot.player.uuid, upstream, events, survivalOps: ['mc.eat', 'mc.torch'], authorize: req => req.method === 'mc.stop' ? true : policy,
  }, { createBridge: async (...a) => { nativeBot = a[0]; return createBodyBridge(...a); } });
  await rcon.run('tp EatOwner 0.5 77 2.5'); await rcon.run('tp EatProof 0.5 77 0.5');
  await rcon.run('gamemode survival EatProof'); await rcon.run('clear EatProof');
  await rcon.run('give EatProof bread 3');
  // Vanilla hunger effect changes real server physiology; no patched observations.
  await rcon.run('effect give EatProof minecraft:hunger 10 255 true');
  await until(async () => /[0-9]+/.test(await rcon.run('data get entity EatProof foodLevel')) && +(await rcon.run('data get entity EatProof foodLevel')).match(/: (\d+)/)?.[1] < 18);
  await rcon.run('effect clear EatProof');
  await new Promise(r => setTimeout(r, 300));
  const token = randomBytes(32).toString('hex');
  endpoint = await startEndpoint({ token, createSession: () => lifecycle.createSession() });
  client = new Connector({ url: endpoint.url, token }); await client.connect();
  const appeared = await client.next(m => m.method === 'body.appeared');
  const body = appeared.params.body;
  assert(appeared.params.data.capabilities.ops.includes('mc.eat'));
  for (const op of ['craft', 'smelt', 'harvest', 'till_sow', 'explore', 'attack', 'sleep']) assert(!appeared.params.data.capabilities.ops.includes(`mc.${op}`));
  await client.next(m => m.method === 'mc.state');
  const beforeFood = await rcon.run('data get entity EatProof foodLevel');
  const req = { id: 'one-native-bite', deadline_s: 10 };
  const eaten = await client.act('mc.eat', body, { item: 'minecraft:bread' }, req);
  assert.equal(eaten.result.code, 'eaten', JSON.stringify(eaten));
  assert.deepEqual(eaten.result.evidence, { item: 'minecraft:bread', count: 1 });
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:bread",count:2}]'), /Test passed/);
  const afterFood = await rcon.run('data get entity EatProof foodLevel');
  assert(+afterFood.match(/: (\d+)/)[1] > +beforeFood.match(/: (\d+)/)[1]);
  assert.deepEqual(await client.act('mc.eat', body, {}, req), eaten);
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:bread",count:2}]'), /Test passed/);
  console.log('PASS native eat: inbound one-item delta + physiology; server inventory/hunger; immutable replay');
  policy = 'not_in_claim';
  assert.equal((await client.act('mc.eat', body, {}, { id: 'revoked' })).result.code, 'not_in_claim');
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:bread",count:2}]'), /Test passed/);
  policy = true;
  assert.equal((await client.act('mc.eat', body, { item: 'minecraft:pufferfish' }, { id: 'unsafe' })).result.code, 'no_item');
  // Hold the real use input, then revoke permission before vanilla bite time.
  await rcon.run('effect give EatProof minecraft:hunger 10 255 true');
  await until(() => nativeBot.food < 15); await rcon.run('effect clear EatProof');
  const cancelled = client.act('mc.eat', body, { item: 'minecraft:bread' }, { id: 'mid-bite-revoke', deadline_s: 10 });
  await until(() => nativeBot.usingHeldItem === true);
  policy = 'not_in_claim';
  const revoked = await cancelled;
  assert.notEqual(revoked.result.status, 'done', JSON.stringify(revoked));
  assert.equal(nativeBot.usingHeldItem, false);
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:bread",count:2}]'), /Test passed/);
  policy = true;
  const stopped = client.act('mc.eat', body, {}, { id: 'mid-bite-stop', deadline_s: 10 });
  await until(() => nativeBot.usingHeldItem === true);
  const stop = await client.act('mc.stop', body, {}, { id: 'stop-eating' });
  assert.equal(stop.result.code, 'stopped');
  assert.equal((await stopped).result.code, 'stopped');
  assert.equal(nativeBot.usingHeldItem, false);
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:bread",count:2}]'), /Test passed/);
  await rcon.run('effect give EatProof minecraft:saturation 1 20 true');
  await until(() => nativeBot.food === 20);
  assert.equal((await client.act('mc.eat', body, {}, { id: 'full-hunger' })).result.code, 'already_satisfied');
  console.log('PASS native eat: mid-bite revocation and Stop release input, await native unwind, no item loss');
  await rcon.run('clear EatProof');
  await rcon.run('item replace entity EatProof inventory.0 with minecraft:bread 3');
  await until(() => nativeBot.inventory.slots[9]?.name === 'bread' && nativeBot.inventory.slots.slice(36, 45).every(s => !s));
  assert.equal((await client.act('mc.eat', body, { item: 'minecraft:bread' }, { id: 'main-inventory-only' })).result.code, 'unsupported');
  assert.equal(nativeBot.usingHeldItem, false);
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{Slot:9b,id:"minecraft:bread",count:3}]'), /Test passed/);
  // Independent native block + selected-slot evidence and server-side world read.
  await rcon.run('clear EatProof');
  await rcon.run('fill -3 76 -3 3 76 3 stone');
  await rcon.run('fill -3 77 -3 3 79 3 air');
  await rcon.run('tp EatProof 0.5 77 0.5');
  await rcon.run('item replace entity EatProof hotbar.0 with minecraft:torch 3');
  await nativeBot.waitForTicks(3);
  await until(() => nativeBot.inventory.slots[36]?.name === 'torch' && nativeBot.entity.onGround && nativeBot.entity.position.distanceTo(new nativeBot.entity.position.constructor(.5,77,.5))<1e-6);
  assert(appeared.params.data.capabilities.ops.includes('mc.torch'));
  const lit = await client.act('mc.torch', body, { force: true }, { id: 'torch-native', deadline_s: 10 });
  assert.equal(lit.result.code, 'lit', JSON.stringify(lit));
  assert.equal(lit.result.evidence.placed, true);
  const p = lit.result.evidence.pos;
  assert.match(await rcon.run(`execute if block ${p.x} ${p.y} ${p.z} minecraft:torch`), /Test passed/);
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:torch",count:2}]'), /Test passed/);
  assert.deepEqual(await client.act('mc.torch', body, {}, { id: 'torch-native', deadline_s: 10 }), lit);
  const already = await client.act('mc.torch', body, {}, { id: 'torch-already', deadline_s: 10 });
  assert.equal(already.result.code, 'lit', JSON.stringify(already));
  assert.equal(already.result.evidence.placed, false);
  assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:torch",count:2}]'), /Test passed/);
  console.log('PASS native torch: target packet + selected inventory; RCON block/count; replay and visible no-op');
  await rcon.run(`setblock ${p.x} ${p.y} ${p.z} air`);
  await until(() => nativeBot.blockAt(new nativeBot.entity.position.constructor(p.x,p.y,p.z))?.name === 'air');
  const look = nativeBot.lookAt;
  try {
    nativeBot.lookAt = async function(...a) { const value = await look.apply(this,a); policy = 'not_in_claim'; return value; };
    const refused = await client.act('mc.torch', body, {force:true}, {id:'torch-mid-look-revoke',deadline_s:10});
    assert.notEqual(refused.result.status, 'done', JSON.stringify(refused));
    assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:torch",count:2}]'), /Test passed/);
    assert.match(await rcon.run(`execute if block ${p.x} ${p.y} ${p.z} air`), /Test passed/);
  } finally { nativeBot.lookAt = look; policy = true; }
  await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
  let stopPromise;
  try {
    nativeBot.lookAt = async function(...a) { const value = await look.apply(this,a); stopPromise ??= client.act('mc.stop', body, {}, {id:'torch-stop'}); await new Promise(r=>setTimeout(r,100)); return value; };
    const stoppedTorch = await client.act('mc.torch', body, {force:true}, {id:'torch-mid-look-stop',deadline_s:10});
    assert.equal((await stopPromise).result.code,'stopped');
    assert.equal(stoppedTorch.result.code,'stopped');
    assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:torch",count:2}]'), /Test passed/);
    assert.match(await rcon.run(`execute if block ${p.x} ${p.y} ${p.z} air`), /Test passed/);
  } finally { nativeBot.lookAt = look; }
  await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
  try {
    nativeBot.lookAt = async function(...a) { const value = await look.apply(this,a); await rcon.run(`setblock ${p.x} ${p.y-1} ${p.z} chest`); await until(()=>nativeBot.blockAt(new nativeBot.entity.position.constructor(p.x,p.y-1,p.z))?.name==='chest'); return value; };
    const changedSupport = await client.act('mc.torch', body, {force:true}, {id:'torch-support-swap',deadline_s:10});
    assert.notEqual(changedSupport.result.status,'done');
    assert.equal(nativeBot.currentWindow,null);
    assert.match(await rcon.run('execute if data entity EatProof Inventory[{id:"minecraft:torch",count:2}]'), /Test passed/);
  } finally { nativeBot.lookAt = look; }
  console.log('PASS native torch: mid-look revocation, Stop and support swap prevent placement/container interaction; inventory unchanged');
  assert.deepEqual(client.violations, []);
  console.log(`PASS native eat: policy revocation and unsafe food no mutation; upstream ${upstream.commit}`);
} finally {
  client?.close();
  try { await endpoint?.close(); } finally { await lifecycle?.close(); observer?.quit(); rcon?.close(); }
}
