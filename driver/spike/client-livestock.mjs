// Physical proof on an explicitly owned disposable loopback Paper only.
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
const until=async fn=>{for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw new Error('native livestock observation did not converge');};
let rcon,observer,lifecycle,endpoint,client;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'FarmOwner'});
 await rcon.run('gamemode creative FarmOwner');await rcon.run('gamerule doMobSpawning false');
 let policy=true,bot;
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'FarmProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps:['mc.feed','mc.breed'],authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];return createBodyBridge(...a);}});
 await rcon.run('fill -3 76 -3 6 76 4 stone');await rcon.run('fill -3 77 -3 6 81 4 air');
 await rcon.run('tp FarmOwner 0.5 77 3.5');await rcon.run('tp FarmProof 0.5 77 0.5');await rcon.run('gamemode survival FarmProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;
 for(const op of ['mc.feed','mc.breed'])assert(appeared.params.data.capabilities.ops.includes(op));
 await client.next(m=>m.method==='mc.state');
 const reset=async(animal='cow',food='wheat',count=2,extra='')=>{
  await rcon.run('kill @e[tag=livestock-proof]');await rcon.run('clear FarmProof');
  await until(()=>!bot.inventory.items().length);
  await rcon.run(`item replace entity FarmProof hotbar.1 with ${food} 4`);
  for(let i=0;i<count;i++)await rcon.run(`summon ${animal} ${2+i*.5} 77 0.5 {NoAI:1b,PersistenceRequired:1b,Tags:["livestock-proof","farm-${i}"],Age:0${extra}}`);
  await bot.waitForTicks(3);
  await until(()=>bot.entity.onGround&&bot.inventory.slots[37]?.count===4&&Object.values(bot.entities).filter(e=>e.name===animal).length===count);
 };
 for(const [animal,food] of Object.entries({cow:'wheat',sheep:'wheat',pig:'carrot',chicken:'wheat_seeds',rabbit:'carrot'})) {
  await reset(animal,food,1);
  const request={id:`feed-${animal}`,deadline_s:5},args={animal};
  const r=await client.act('mc.feed',body,args,request);assert.equal(r.result.code,'fed',JSON.stringify(r));assert.deepEqual(r.result.evidence,{animal,fed:1});
  assert.match(await rcon.run('data get entity FarmProof Inventory[{Slot:1b}].count'),/3/);
  assert.match(await rcon.run('data get entity @e[tag=farm-0,limit=1] InLove'),/[1-9][0-9]*/);
  assert.deepEqual(await client.act('mc.feed',body,args,request),r);
 }
 await reset();const pair=await client.act('mc.breed',body,{animal:'cow'},{id:'breed-cows',deadline_s:5});assert.equal(pair.result.code,'bred',JSON.stringify(pair));assert.deepEqual(pair.result.evidence,{animal:'cow',fed:2});
 assert.match(await rcon.run('data get entity FarmProof Inventory[{Slot:1b}].count'),/2/);
 for(let i=0;i<2;i++)assert.match(await rcon.run(`data get entity @e[tag=farm-${i},limit=1] InLove`),/[1-9][0-9]*/);
 console.log('PASS native livestock: five species feed, distinct cow pair breed, native hearts + inventory loss, independent RCON, immutable replay');
 await reset();const look=bot.lookAt;
 const unchanged=async()=>assert.match(await rcon.run('data get entity FarmProof Inventory[{Slot:1b}].count'),/4/);
 try{bot.lookAt=async function(...a){policy='not_in_claim';return look.apply(this,a);};const r=await client.act('mc.feed',body,{animal:'cow'},{id:'revoked'});assert.notEqual(r.result.status,'done');await unchanged();}finally{bot.lookAt=look;policy=true;}
 await bot.waitForTicks(3);let stop;
 try{bot.lookAt=async function(...a){stop??=client.act('mc.stop',body,{},{id:'stop-feed'});await new Promise(r=>setTimeout(r,100));return look.apply(this,a);};const r=await client.act('mc.feed',body,{animal:'cow'},{id:'stopped'});assert(stop,JSON.stringify(r));assert.equal((await stop).result.code,'stopped');assert.equal(r.result.code,'stopped');await unchanged();}finally{bot.lookAt=look;}
 await bot.waitForTicks(3);
 try{bot.lookAt=async function(...a){await new Promise(r=>setTimeout(r,1200));return look.apply(this,a);};const r=await client.act('mc.feed',body,{animal:'cow'},{id:'expired',deadline_s:1});assert.equal(r.result.code,'deadline',JSON.stringify(r));await unchanged();}finally{bot.lookAt=look;}
 await bot.waitForTicks(3);const reuse=await client.act('mc.feed',body,{animal:'cow'},{id:'reuse',deadline_s:5});assert.equal(reuse.result.code,'fed',JSON.stringify(reuse));assert.deepEqual(client.violations,[]);
 console.log('PASS native livestock: final-look policy/Stop/deadline deny sends, full unwind, subsequent real feed');
} finally {client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();await rcon?.close();}
