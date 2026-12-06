// Real opted-in hostile combat on an owned disposable loopback Paper fixture.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {joinOwner} from '../src/owner.mjs';
import {Rcon} from '../src/rcon.mjs';
import {Connector} from '../src/client.mjs';
import {loadUpstream} from '../../client-adapter/upstream.mjs';
import {createBodyBridge} from '../../client-adapter/body-bridge.mjs';
import {createPlayerLifecycle} from '../../client-adapter/player.mjs';
import {startEndpoint} from '../../client-adapter/endpoint.mjs';
if(process.env.CRAFTMAX_CLIENT_SURVIVAL!=='yes'||process.env.MC_HOST!=='127.0.0.1')throw new Error('owned disposable loopback fixture required');
const until=async fn=>{for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw new Error('native observation did not converge');};
let rcon,observer,lifecycle,endpoint,client;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'FightOwner'});
 await rcon.run('gamemode creative FightOwner');await rcon.run('difficulty normal');
 await rcon.run('gamerule doMobSpawning false');await rcon.run('gamerule doDaylightCycle false');await rcon.run('time set midnight');
 let policy=true,nativeBot;
 const survivalOps=process.argv.includes('--all-supported')?['mc.smelt','mc.attack','mc.harvest','mc.till_sow','mc.eat','mc.torch','mc.sleep','mc.explore','mc.craft']:['mc.attack'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'FightProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{nativeBot=a[0];return createBodyBridge(...a);}});
 await rcon.run('fill -3 76 -3 5 76 3 stone');await rcon.run('fill -3 77 -3 5 80 3 air');
 await rcon.run('tp FightOwner 0.5 77 3.5');await rcon.run('tp FightProof 0.5 77 0.5');
 await rcon.run('gamemode survival FightProof');await rcon.run('clear FightProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;
 for(const op of survivalOps)assert(appeared.params.data.capabilities.ops.includes(op));assert.equal(appeared.params.data.capabilities.ops.includes('mc.smelt'),survivalOps.includes('mc.smelt'));
 await client.next(m=>m.method==='mc.state');
 const reset=async(nbt='')=>{
  await rcon.run('kill @e[type=zombie]');
  await until(()=>!Object.values(nativeBot.entities).some(e=>e.name==='zombie'));
  await rcon.run('kill @e[type=item]');await rcon.run('clear FightProof');
  await until(()=>nativeBot.inventory.items().length===0 && !nativeBot.heldItem);
  await rcon.run('tp FightProof 0.5 77 0.5');
  await rcon.run(`summon zombie 2.5 77 0.5 {NoAI:1b,Silent:1b,PersistenceRequired:1b,Tags:["combat-proof"],${nbt}}`);
  await nativeBot.waitForTicks(3); // Observe fresh gravity/teleport settlement after native cleanup.
  await until(()=>Object.values(nativeBot.entities).some(e=>e.name==='zombie')&&nativeBot.entity.onGround&&nativeBot.entity.position.distanceTo(new nativeBot.entity.position.constructor(.5,77,.5))<1e-6);
 };
 const health=()=>rcon.run('data get entity @e[type=zombie,tag=combat-proof,limit=1] Health');
 await reset();
 const before=await health(),origin=nativeBot.entity.position.clone();
 const request={id:'x'.repeat(128),deadline_s:10};
 const hit=await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},request);
 assert.equal(hit.result.code,'attacked',JSON.stringify(hit));assert.equal(hit.result.evidence.killed,false);
 assert(+(await health()).match(/: ([\d.]+)f/)[1] < +before.match(/: ([\d.]+)f/)[1]);
 assert.deepEqual(await client.act('mc.attack',body,{mob:'minecraft:cow'},request),hit);
 assert(nativeBot.entity.position.distanceTo(origin)<.05);
 console.log('PASS native attack: own server damage packet + RCON health, stationary bare hand, max-ID immutable replay');
 await reset('Health:1f');
 const killed=await client.act('mc.attack',body,{mob:'minecraft:zombie'},{id:'kill',deadline_s:10});
 assert.equal(killed.result.code,'attacked',JSON.stringify(killed));assert.equal(killed.result.evidence.killed,true);
 assert.match(await rcon.run('execute unless entity @e[type=zombie,tag=combat-proof]'),/Test passed/);
 console.log('PASS native attack: default kill requires explicit native death, no loot pickup or pursuit');
 await reset('CustomName:\'{"text":"Protected"}\'');
 const namedHealth=await health();
 assert.equal((await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'named'})).result.code,'none_found');
 assert.equal(await health(),namedHealth);
 assert.equal((await client.act('mc.attack',body,{mob:'minecraft:player'},{id:'player'})).result.code,'unsupported');
 assert.equal((await client.act('mc.attack',body,{mob:'minecraft:cow'},{id:'passive'})).result.code,'unsupported');
 await reset();await rcon.run('fill 1 77 -1 1 79 1 stone');
 await until(()=>nativeBot.blockAt(new nativeBot.entity.position.constructor(1,78,0))?.name==='stone');
 const wallHealth=await health();
 assert.notEqual((await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'wall'})).result.status,'done');
 assert.equal(await health(),wallHealth);await rcon.run('fill 1 77 -1 1 79 1 air');
 await until(()=>nativeBot.blockAt(new nativeBot.entity.position.constructor(1,78,0))?.name==='air');
 console.log('PASS native attack: named/player/passive exclusion and native LOS block behind-wall hit');
 // Revoke/Stop after the pinned body has crossed an actual async equipment gate.
 const equip=nativeBot.equip;
 await rcon.run('item replace entity FightProof hotbar.0 with minecraft:wooden_axe');
 await until(()=>nativeBot.inventory.slots[36]?.name==='wooden_axe');
 // Weapon-bearing inventory is refused before any upstream equip can run.
 assert.equal((await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'weapon-refusal'})).result.code,'unsupported');
 await rcon.run('clear FightProof');await until(()=>nativeBot.inventory.items().length===0);
 const attack=nativeBot.attack;let stopPromise;
 try {
  nativeBot.attack=function(...a){policy='not_in_claim';return attack.apply(this,a);};
  const h=await health();const refused=await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'final-gate-revoke'});
  assert.notEqual(refused.result.status,'done');assert.equal(await health(),h);
 } finally {nativeBot.attack=attack;nativeBot.equip=equip;policy=true;}
 await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
 try {
  nativeBot.attack=async function(...a){stopPromise??=client.act('mc.stop',body,{},{id:'stop-combat'});await new Promise(r=>setTimeout(r,100));return attack.apply(this,a);};
  const h=await health();const stopped=await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'final-gate-stop'});
  assert.equal((await stopPromise).result.code,'stopped');assert.equal(stopped.result.code,'stopped');assert.equal(await health(),h);
 } finally {nativeBot.attack=attack;}
 console.log('PASS native attack: capability profile, equipment refusal, final-effect revocation and Stop no damage/unwind');
 await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
 try {
  nativeBot.attack=async function(...a){await new Promise(r=>setTimeout(r,1200));return attack.apply(this,a);};
  const h=await health();const expired=await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'final-gate-deadline',deadline_s:1});
  assert.equal(expired.result.code,'deadline');assert.equal(expired.result.status,'timed_out');assert.equal(await health(),h);
 } finally {nativeBot.attack=attack;}
 await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
 const reuse=await client.act('mc.attack',body,{mob:'minecraft:zombie',kill:false},{id:'after-deadline',deadline_s:5});
 assert.equal(reuse.result.code,'attacked',JSON.stringify(reuse));assert.deepEqual(client.violations,[]);
 console.log('PASS native attack: outer deadline blocks delayed hit, full unwind permits new native hit');
} finally {
 client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();
 if(rcon){await rcon.run('kill @e[type=zombie]').catch(()=>{});await rcon.run('gamerule doDaylightCycle true').catch(()=>{});await rcon.close();}
}
