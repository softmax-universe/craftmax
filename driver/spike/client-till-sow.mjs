// Physical survival proof: only an explicitly owned disposable loopback server.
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
try{
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'SowOwner'});
 await rcon.run('gamemode creative SowOwner');await rcon.run('gamerule doMobSpawning false');await rcon.run('gamerule randomTickSpeed 0');
 let policy=true,bot;
 const survivalOps=process.argv.includes('--all-supported')?['mc.smelt','mc.till_sow','mc.harvest','mc.attack','mc.eat','mc.torch','mc.sleep','mc.explore','mc.craft']:['mc.till_sow'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'SowProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];return createBodyBridge(...a);}});
 await rcon.run('fill -3 76 -3 5 76 3 stone');await rcon.run('fill -3 77 -3 5 80 3 air');
 await rcon.run('tp SowOwner 0.5 77 3.5');await rcon.run('tp SowProof 0.5 77 0.5');await rcon.run('gamemode survival SowProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;
 for(const op of survivalOps)assert(appeared.params.data.capabilities.ops.includes(op));assert.equal(appeared.params.data.capabilities.ops.includes('mc.smelt'),survivalOps.includes('mc.smelt'));
 await client.next(m=>m.method==='mc.state');
 const at=(x,y,z)=>new bot.entity.position.constructor(x,y,z);
 const reset=async(seed='wheat_seeds',soil='dirt')=>{
  await rcon.run('clear SowProof');await until(()=>!bot.heldItem&&bot.inventory.items().length===0);
  await rcon.run('setblock 2 77 0 air');await rcon.run(`setblock 2 76 0 ${soil}`);
  await rcon.run('item replace entity SowProof hotbar.0 with wooden_hoe');await rcon.run(`item replace entity SowProof hotbar.1 with ${seed} 3`);
  await bot.waitForTicks(3); // Observe fresh gravity/teleport settlement after native cleanup.
  await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo(at(.5,77,.5))<1e-6&&bot.inventory.slots[36]?.name==='wooden_hoe'&&bot.inventory.slots[37]?.name===seed&&bot.blockAt(at(2,77,0))?.name==='air'&&bot.blockAt(at(2,76,0))?.name===soil);
 };
 const args=seed=>({x:2,y:76,z:0,seed:`minecraft:${seed}`});
 const unchanged=async()=>{assert.match(await rcon.run('execute if block 2 76 0 dirt'),/Test passed/);assert.match(await rcon.run('execute if block 2 77 0 air'),/Test passed/);assert.match(await rcon.run('data get entity SowProof Inventory[{Slot:1b}].count'),/3/);};
 const origin=at(.5,77,.5);
 for(const [seed,crop]of Object.entries({wheat_seeds:'wheat',carrot:'carrots',potato:'potatoes',beetroot_seeds:'beetroots'})){
  await reset(seed);const request={id:`sow-${seed}`,deadline_s:5};
  const r=await client.act('mc.till_sow',body,args(seed),request);assert.equal(r.result.code,'sown',JSON.stringify(r));assert.deepEqual(r.result.evidence,{pos:{x:2,y:76,z:0},seed:`minecraft:${seed}`});
  assert.match(await rcon.run(`execute if block 2 77 0 ${crop}`),/Test passed/);assert.match(await rcon.run('execute if block 2 76 0 farmland'),/Test passed/);
  assert.match(await rcon.run('data get entity SowProof Inventory[{Slot:1b}].count'),/2/);assert(bot.entity.position.distanceTo(origin)<.05);
  assert.deepEqual(await client.act('mc.till_sow',body,args(seed),request),r);
 }
 console.log('PASS native till_sow: four seeds, native soil/crop plus selected inventory loss, independent RCON, immutable replay, stationary actor');
 await reset('wheat_seeds','farmland');assert.equal((await client.act('mc.till_sow',body,args('wheat_seeds'),{id:'existing-farmland',deadline_s:5})).result.code,'sown');
 const look=bot.lookAt;await reset();
 try{bot.lookAt=async function(...a){policy='not_in_claim';return look.apply(this,a);};const r=await client.act('mc.till_sow',body,args('wheat_seeds'),{id:'revoked'});assert.notEqual(r.result.status,'done');await unchanged();}finally{bot.lookAt=look;policy=true;}
 await bot.waitForTicks(3);await until(()=>bot.entity.onGround);let stop;
 try{bot.lookAt=async function(...a){stop??=client.act('mc.stop',body,{},{id:'stop-sow'});await new Promise(r=>setTimeout(r,100));return look.apply(this,a);};const r=await client.act('mc.till_sow',body,args('wheat_seeds'),{id:'stopped'});assert(stop,JSON.stringify(r));assert.equal((await stop).result.code,'stopped');assert.equal(r.result.code,'stopped');await unchanged();}finally{bot.lookAt=look;}
 await bot.waitForTicks(3);await until(()=>bot.entity.onGround);
 try{bot.lookAt=async function(...a){await new Promise(r=>setTimeout(r,1200));return look.apply(this,a);};const r=await client.act('mc.till_sow',body,args('wheat_seeds'),{id:'expired',deadline_s:1});assert.equal(r.result.code,'deadline',JSON.stringify(r));await unchanged();}finally{bot.lookAt=look;}
 await bot.waitForTicks(3);await until(()=>bot.entity.onGround);const reuse=await client.act('mc.till_sow',body,args('wheat_seeds'),{id:'reuse',deadline_s:5});assert.equal(reuse.result.code,'sown',JSON.stringify(reuse));assert.deepEqual(client.violations,[]);
 console.log('PASS native till_sow: existing farmland, final-look policy revocation/Stop/deadline, no unauthorized mutation, full unwind and subsequent real sow');
}finally{client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();if(rcon){await rcon.run('gamerule randomTickSpeed 3').catch(()=>{});await rcon.close();}}
