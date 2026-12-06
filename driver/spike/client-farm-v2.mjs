// Owned disposable Paper qualification of trusted reach and replant profiles.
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
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const until=async fn=>{for(let i=0;i<240;i++){if(await fn())return;await pause(50);}throw new Error('native observation did not converge');};
let rcon,observer,lifecycle,endpoint,client,bot,bridge;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'FarmV2Owner'});
 await rcon.run('gamemode creative FarmV2Owner');await rcon.run('gamerule doMobSpawning false');await rcon.run('gamerule randomTickSpeed 0');
 let policy=true,serial=0;
 const ops=['mc.smelt','mc.harvest','mc.till_sow','mc.attack','mc.eat','mc.torch','mc.sleep','mc.explore','mc.craft'];
 const profiles=['harvest-reach-v2','till-sow-reach-v2','harvest-replant-v2'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'FarmV2Proof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps:ops,survivalProfiles:profiles,authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];bridge=await createBodyBridge(...a);return bridge;}});
 const at=(x,y,z)=>new bot.entity.position.constructor(x,y,z);
 await rcon.run('fill -3 76 -4 14 76 4 stone');await rcon.run('fill -3 77 -4 14 81 4 air');
 // Keep the ordinary near snapshot below its forty-block cap without inventing
 // observations. The supported approach platform remains intact.
 await rcon.run('fill 2 74 -6 4 76 0 air');await rcon.run('fill 5 74 -6 8 76 -4 air');
 await rcon.run('tp FarmV2Owner 0.5 77 3.5');await rcon.run('gamemode survival FarmV2Proof');
 const settle=async(x,z=.5)=>{await rcon.run(`tp FarmV2Proof ${x.toFixed(2)} 77 ${z.toFixed(2)}`);await bot.waitForTicks(4);try{await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo(at(x,77,z))<.01);}catch(e){console.error('settle failure',bot.entity.position,bot.entity.onGround,bot.entity.velocity,await rcon.run('data get entity FarmV2Proof Pos'));throw e;}};
 const clear=async()=>{await rcon.run('kill @e[type=item]');await rcon.run('clear FarmV2Proof');await until(()=>!bot.heldItem&&bot.inventory.items().length===0);bot.setQuickBarSlot(0);};
 const reset=async(crop='wheat',replant=false,distant=true)=>{
  policy=true;await clear();await settle(5.5);
  await rcon.run('setblock 8 77 0 air');await rcon.run('setblock 8 76 0 farmland[moisture=7]');
  await until(()=>bot.blockAt(at(8,77,0))?.name==='air');
  const seed={wheat:'wheat_seeds',carrots:'carrot',potatoes:'potato',beetroots:'beetroot_seeds'}[crop];
  await rcon.run(`item replace entity FarmV2Proof hotbar.0 with ${seed} 1`);await until(()=>bot.heldItem?.name===seed);
  const tag=`fixture-custody-${++serial}`;bridge.body.start({kind:'place',tag,sessionId:bridge.port.sessionId,x:8,y:77,z:0,block:seed,timeout:5});
  await until(()=>{bridge.body.advance(bridge.observe());return bridge.body.unwound&&!bridge.body.running;});
  assert.equal(bridge.body.results().find(r=>r.tag===tag)?.status,'done');
  await clear();await rcon.run(`setblock 8 77 0 ${crop}[age=${crop==='beetroots'?3:7}]`);
  await until(()=>Number(bot.blockAt(at(8,77,0))?.getProperties().age)===(crop==='beetroots'?3:7));
  if(replant){await rcon.run(`item replace entity FarmV2Proof hotbar.1 with ${seed} 3`);await until(()=>bot.inventory.slots[37]?.name===seed);}
  await settle(distant?5:5.5,distant?-3:.5);await bot.lookAt(at(8.5,77.5,.5),true);await bot.waitForTicks(2);
 };
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;await client.next(m=>m.method==='mc.state');
 for(const op of ops)assert(appeared.params.data.capabilities.ops.includes(op));
 const act=(op,args,id,deadline_s=12)=>client.act(op,body,args,{id,deadline_s});
 const cropIs=async name=>assert.match(await rcon.run(`execute if block 8 77 0 ${name}`),/Test passed/);
 for(const crop of ['wheat','carrots','potatoes','beetroots']) {
  await reset(crop);console.log('crop perception',JSON.stringify(bridge.observe().near.filter(b=>b.name===crop)));const args={crop,count:1};const r=await act('mc.harvest',args,`reach-${crop}`);
  console.log('reach result',crop,JSON.stringify(r),bot.entity.position);
  assert.equal(r.result.code,'harvested');assert.deepEqual(r.result.evidence,{changed:1,replanted:0});await cropIs('air');assert(bot.entity.position.distanceTo(at(5,77,-3))>.1);
  const native=await rcon.run('data get entity FarmV2Proof Pos');console.log('RCON arrival',native);
  assert.deepEqual(await act('mc.harvest',args,`reach-${crop}`),r);
 }
 console.log('PASS reach harvest: four crops, actual movement/RCON air, replay');
 for(const crop of ['wheat','carrots','potatoes','beetroots']) {
  await reset(crop,true,false);const args={crop,count:64,replant:true};const r=await act('mc.harvest',args,`replant-${crop}`);
  console.log('replant result',crop,JSON.stringify(r));assert.equal(r.result.code,'harvested');assert.deepEqual(r.result.evidence,{changed:1,replanted:1});await cropIs(`${crop}[age=0]`);
  assert.match(await rcon.run('data get entity FarmV2Proof Inventory[{Slot:1b}].count'),/2/);assert(bot.entity.position.distanceTo(at(5.5,77,.5))<.05);
  assert.deepEqual(await act('mc.harvest',args,`replant-${crop}`),r);
 }
 console.log('PASS replant: four crops, distinct native/RCON crop and seed decrement, replay');
 // Distant soil uses the same movement rail, then real native hoe/seed effects.
 await clear();await rcon.run('setblock 8 78 0 air');await rcon.run('setblock 8 77 0 dirt');
 await rcon.run('item replace entity FarmV2Proof hotbar.0 with wooden_hoe');await rcon.run('item replace entity FarmV2Proof hotbar.1 with wheat_seeds 3');
 await until(()=>bot.inventory.slots[36]?.name==='wooden_hoe'&&bot.inventory.slots[37]?.name==='wheat_seeds');await settle(5,-3);await bot.lookAt(at(8.5,77.5,.5),true);
 const sown=await act('mc.till_sow',{x:8,y:77,z:0,seed:'minecraft:wheat_seeds'},'reach-sow');console.log('sow result',JSON.stringify(sown),bot.entity.position);assert.equal(sown.result.code,'sown');assert.match(await rcon.run('execute if block 8 78 0 wheat'),/Test passed/);assert(bot.entity.position.distanceTo(at(5,77,-3))>.1);assert.match(await rcon.run('execute if block 8 77 0 farmland'),/Test passed/);assert.match(await rcon.run('data get entity FarmV2Proof Inventory[{Slot:1b}].count'),/2/);
 await rcon.run('setblock 8 78 0 air');await rcon.run('setblock 8 77 0 air');
 console.log('PASS reach till/sow: actual movement, soil/crop and seed RCON witnesses');
 // Faults happen after confirmed harvest, inside the final awaited native plant look.
 const look=bot.lookAt;
 for(const fault of ['policy','stop','deadline']) {
  await reset('wheat',true,false);let armed=false,stop;
  try {
   bot.lookAt=async function(...a){if(bot.heldItem?.name==='wheat_seeds'&&!armed){armed=true;if(fault==='policy')policy='not_in_claim';if(fault==='stop')stop=act('mc.stop',{},`stop-${fault}`);await pause(fault==='deadline'?1200:100);}return look.apply(this,a);};
   const r=await act('mc.harvest',{crop:'wheat',count:1,replant:true},`plant-${fault}`,fault==='deadline'?1:8);console.log('plant fault',fault,JSON.stringify(r));assert(armed);assert.notEqual(r.result.status,'done');assert.deepEqual(r.result.evidence,{changed:1,replanted:0});await cropIs('air');assert.match(await rcon.run('data get entity FarmV2Proof Inventory[{Slot:1b}].count'),/3/);if(stop)assert.equal((await stop).result.code,'stopped');if(fault==='deadline')assert.equal(r.result.code,'deadline');
  } finally {bot.lookAt=look;policy=true;}
 }
 console.log('PASS replant final-look policy/Stop/deadline: harvest1/replant0 retained; seed and empty crop unchanged');
 for(const fault of ['policy','stop']) {
  await reset();const write=bot._client.write;let armed=false,stop;
  try {
   bot._client.write=function(name,p){const result=write.call(this,name,p);if(!armed&&['position','position_look'].includes(name)&&bot.entity.position.distanceTo(at(5,77,-3))>.1){armed=true;if(fault==='policy')policy='not_in_claim';else stop=act('mc.stop',{},'stop-during-reach');}return result;};
   const r=await act('mc.harvest',{crop:'wheat',count:1},`reach-${fault}`);console.log('reach fault',fault,JSON.stringify(r),bot.entity.position);assert(armed);assert.notEqual(r.result.status,'done');await cropIs('wheat[age=7]');if(stop)assert.equal((await stop).result.code,'stopped');
  } finally {bot._client.write=write;policy=true;}
 }
 console.log('PASS reach: policy/Stop after actual sent movement, no harvest');
 await reset('wheat',true,true);
 const combined=await act('mc.harvest',{crop:'wheat',count:1,replant:true},'reach-and-replant');console.log('combined result',JSON.stringify(combined));assert.equal(combined.result.code,'harvested');assert.deepEqual(combined.result.evidence,{changed:1,replanted:1});await cropIs('wheat[age=0]');
 console.log('PASS combined reach and replant with carried seed and actual crop/seed witnesses');
 assert.deepEqual(client.violations,[]);
} finally {
 client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();if(rcon){await rcon.run('gamerule randomTickSpeed 3').catch(()=>{});await rcon.close();}
}
