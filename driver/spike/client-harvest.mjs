// Native crop effects on an explicitly owned disposable loopback Paper fixture.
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
 observer=await joinOwner({port:+process.env.MC_PORT,username:'FarmOwner'});
 await rcon.run('gamemode creative FarmOwner');await rcon.run('gamerule doMobSpawning false');await rcon.run('gamerule randomTickSpeed 0');
 let policy=true,nativeBot,bridge,fixtureId=0;
 const survivalOps=process.argv.includes('--all-supported')?['mc.smelt','mc.harvest','mc.till_sow','mc.attack','mc.eat','mc.torch','mc.sleep','mc.explore','mc.craft']:['mc.harvest'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'FarmProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{nativeBot=a[0];bridge=await createBodyBridge(...a);return bridge;}});
 await rcon.run('fill -3 76 -3 5 76 3 stone');await rcon.run('fill -3 77 -3 5 80 3 air');
 await rcon.run('tp FarmOwner 0.5 77 3.5');await rcon.run('tp FarmProof 0.5 77 0.5');
 await rcon.run('gamemode survival FarmProof');await rcon.run('clear FarmProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;
 for(const op of survivalOps)assert(appeared.params.data.capabilities.ops.includes(op));assert.equal(appeared.params.data.capabilities.ops.includes('mc.smelt'),survivalOps.includes('mc.smelt'));
 await client.next(m=>m.method==='mc.state');
 const at=(x,y,z)=>new nativeBot.entity.position.constructor(x,y,z);
 // Keep the crop outside passive pickup reach; harvest does not forbid vanilla pickups.
 const reset=async(crop='wheat',age=7)=>{
  await rcon.run('kill @e[type=item]');await rcon.run('clear FarmProof');
  await until(()=>!nativeBot.heldItem && nativeBot.inventory.items().length===0);
  await rcon.run('setblock 3 77 0 air');await rcon.run('setblock 3 76 0 farmland[moisture=7]');
  await until(()=>nativeBot.blockAt(at(3,77,0))?.name==='air');
  const seed={wheat:'wheat_seeds',carrots:'carrot',potatoes:'potato',beetroots:'beetroot_seeds'}[crop];
  await rcon.run(`item replace entity FarmProof hotbar.0 with ${seed} 1`);
  await until(()=>nativeBot.inventory.slots[36]?.name===seed);
  // Real pinned placement establishes crop custody; RCON merely matures it.
  const tag=`fixture-own-crop-${++fixtureId}`;
  bridge.body.start({kind:'place',tag,sessionId:bridge.port.sessionId,x:3,y:77,z:0,block:seed,timeout:5});
  await until(()=>{bridge.body.advance(bridge.observe());return bridge.body.unwound && !bridge.body.running;});
  const placed=bridge.body.results().find(r=>r.tag===tag);
  assert.equal(placed?.status,'done',JSON.stringify(placed));
  await until(()=>nativeBot.blockAt(at(3,77,0))?.name===crop);
  await rcon.run('clear FarmProof');await until(()=>!nativeBot.heldItem && nativeBot.inventory.items().length===0);
  await rcon.run(`setblock 3 77 0 ${crop}[age=${age}]`);
  await nativeBot.waitForTicks(3); // Observe fresh gravity/teleport settlement after native cleanup.
  try {await until(()=>nativeBot.entity.onGround && nativeBot.entity.position.distanceTo(at(.5,77,.5))<1e-6 && nativeBot.blockAt(at(3,77,0))?.name===crop && Number(nativeBot.blockAt(at(3,77,0)).getProperties().age)===age);}
  catch(e){console.error('reset projection',{pos:nativeBot.entity.position,onGround:nativeBot.entity.onGround,block:nativeBot.blockAt(at(3,77,0))?.name,properties:nativeBot.blockAt(at(3,77,0))?.getProperties()});throw e;}
 };
 const cropIs=async name=>assert.match(await rcon.run(`execute if block 3 77 0 ${name}`),/Test passed/);
 const origin=at(.5,77,.5);
 for(const [crop,age] of [['wheat',7],['carrots',7],['potatoes',7],['beetroots',3]]) {
  await reset(crop,age);
  const request={id:`native-${crop}`,deadline_s:5},before=await rcon.run('data get entity FarmProof Inventory');
  const r=await client.act('mc.harvest',body,{crop,count:1},request);
  assert.equal(r.result.code,'harvested',JSON.stringify(r));assert.deepEqual(r.result.evidence,{changed:1,replanted:0});await cropIs('air');
  assert.deepEqual(await client.act('mc.harvest',body,{crop,count:64},request),r);
  assert(nativeBot.entity.position.distanceTo(origin)<.05);assert.equal(await rcon.run('data get entity FarmProof Inventory'),before);
 }
 console.log('PASS native harvest: four ripe crop types, inbound break + independent RCON air, no transfer/replant/travel, immutable replay');
 await reset('wheat',2);
 assert.equal((await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'immature'})).result.code,'none_found');await cropIs('wheat[age=2]');
 await reset();await rcon.run('item replace entity FarmProof inventory.0 with minecraft:wooden_hoe');
 await until(()=>nativeBot.inventory.items().length>0);
 assert.equal((await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'equipment'})).result.code,'unsupported');await cropIs('wheat[age=7]');
 console.log('PASS native harvest: immature crop and inventory-bearing profile refused without mutation');
 await reset();const look=nativeBot.lookAt;
 try {
  nativeBot.lookAt=async function(...a){policy='not_in_claim';return look.apply(this,a);};
  const r=await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'late-revoke'});assert.notEqual(r.result.status,'done');await cropIs('wheat[age=7]');
 } finally {nativeBot.lookAt=look;policy=true;}
 await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
 let stop;
 try {
  nativeBot.lookAt=async function(...a){stop??=client.act('mc.stop',body,{},{id:'stop-harvest'});await new Promise(r=>setTimeout(r,100));return look.apply(this,a);};
  const r=await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'late-stop'});assert(stop,JSON.stringify({r,interrupt:nativeBot.interrupt_code,inventory:nativeBot.inventory.items().map(s=>s.name),grounded:nativeBot.entity.onGround,pos:nativeBot.entity.position}));assert.equal((await stop).result.code,'stopped');assert.equal(r.result.code,'stopped');await cropIs('wheat[age=7]');
 } finally {nativeBot.lookAt=look;}
 await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
 try {
  nativeBot.lookAt=async function(...a){await new Promise(r=>setTimeout(r,1200));return look.apply(this,a);};
  const r=await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'late-deadline',deadline_s:1});assert.equal(r.result.status,'timed_out',JSON.stringify(r));assert.equal(r.result.code,'deadline');await cropIs('wheat[age=7]');
 } finally {nativeBot.lookAt=look;}
 await nativeBot.waitForTicks(3);await until(()=>nativeBot.entity.onGround);
 const reuse=await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'reuse',deadline_s:5});assert.equal(reuse.result.code,'harvested',JSON.stringify(reuse));
 assert.deepEqual(client.violations,[]);
 await reset();
 try {
  let replaced=false;
  nativeBot.lookAt=async function(...a){
   if(!replaced){replaced=true;await rcon.run('setblock 3 77 0 air');await until(()=>nativeBot.blockAt(at(3,77,0))?.name==='air');await rcon.run('setblock 3 77 0 wheat[age=7]');await until(()=>nativeBot.blockAt(at(3,77,0))?.name==='wheat');}
   return look.apply(this,a);
  };
  const lost=await client.act('mc.harvest',body,{crop:'wheat',count:1},{id:'lost-custody',deadline_s:5});assert.notEqual(lost.result.status,'done',JSON.stringify(lost));assert.equal(lost.result.evidence.changed,0);await cropIs('wheat[age=7]');
 } finally {nativeBot.lookAt=look;}
 console.log('PASS native harvest: identical ripe replacement after awaited look loses upstream no-grief custody and is not broken');
 console.log('PASS native harvest: final awaited native look revocation/Stop/deadline, crop unchanged, full unwind and subsequent real break');
} finally {
 client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();
 if(rcon){await rcon.run('gamerule randomTickSpeed 3').catch(()=>{});await rcon.close();}
}
