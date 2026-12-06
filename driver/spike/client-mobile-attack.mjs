// Real mobile barehand combat on an owned disposable loopback Paper fixture.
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
let rcon,owner,lifecycle,endpoint,client,bot,bridge;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 owner=await joinOwner({port:+process.env.MC_PORT,username:'MobileOwner'});
 await rcon.run('gamemode creative MobileOwner');await rcon.run('difficulty normal');await rcon.run('gamerule doMobSpawning false');await rcon.run('gamerule doDaylightCycle false');await rcon.run('time set midnight');
 let policy=true,serial=0;
 const survivalOps=['mc.smelt','mc.attack','mc.harvest','mc.till_sow','mc.eat','mc.torch','mc.sleep','mc.explore','mc.craft'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'MobileProof'},ownerUuid:owner.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,survivalProfiles:['attack-mobile-v2'],authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];bridge=await createBodyBridge(...a);return bridge;}});
 await rcon.run('fill -3 76 -4 16 76 4 stone');await rcon.run('fill -3 77 -4 16 82 4 air');
 await rcon.run('tp MobileOwner 0.5 77 3.5');await rcon.run('gamemode survival MobileProof');
 const at=(x,y=77,z=.5)=>new bot.entity.position.constructor(x,y,z);
 const reset=async(nbt='')=>{
  policy=true;await rcon.run('kill @e[type=zombie]');await rcon.run('kill @e[type=item]');await rcon.run('clear MobileProof');
  await until(()=>!Object.values(bot.entities).some(e=>e.name==='zombie')&&!bot.inventory.items().length&&!bot.heldItem);
  bot.setQuickBarSlot(0);await rcon.run('tp MobileProof 0.5 77 0.5');await bot.waitForTicks(4);
  await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo(at(.5))<.01);
  await rcon.run(`summon zombie 7.5 77 0.5 {NoAI:1b,Silent:1b,PersistenceRequired:1b,Tags:["mobile-proof"],${nbt}}`);
  await until(()=>Object.values(bot.entities).some(e=>e.name==='zombie'));await bot.lookAt(at(7.5,78),true);
 };
 const health=async()=>+(await rcon.run('data get entity @e[type=zombie,tag=mobile-proof,limit=1] Health')).match(/: ([\d.]+)f/)[1];
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;await client.next(m=>m.method==='mc.state');
 for(const op of survivalOps)assert(appeared.params.data.capabilities.ops.includes(op));
 const act=(args,id,deadline_s=15)=>client.act('mc.attack',body,args,{id,deadline_s});
 await reset();const h=await health(),origin=bot.entity.position.clone();
 const hit=await act({mob:'minecraft:zombie',kill:false},'mobile-hit');console.log('hit',JSON.stringify(hit),bot.entity.position);
 assert.equal(hit.result.code,'attacked');assert.equal(hit.result.evidence.killed,false);assert(bot.entity.position.distanceTo(origin)>3);
 assert((await health())<h);
 assert.deepEqual(await act({mob:'minecraft:cow'},'mobile-hit'),hit);
 console.log('PASS mobile native approach + own-damage witness, RCON health/position, immutable replay',await rcon.run('data get entity MobileProof Pos'));
 await reset('Health:2f');const killed=await act({mob:'minecraft:zombie'},'mobile-kill',30);console.log('kill',JSON.stringify(killed));
 assert.equal(killed.result.code,'attacked');assert.equal(killed.result.evidence.killed,true);assert.match(await rcon.run('execute unless entity @e[type=zombie,tag=mobile-proof]'),/Test passed/);
 console.log('PASS mobile repeated native hits and knockback re-approach, explicit native death + RCON absence');
 await reset('CustomName:\'{"text":"Protected"}\'');const namedHealth=await health();const stationary=bot.entity.position.clone();
 assert.equal((await act({mob:'minecraft:zombie',kill:false},'mobile-named')).result.code,'none_found');assert.equal(await health(),namedHealth);assert(bot.entity.position.distanceTo(stationary)<.05);
 for(const mob of ['minecraft:player','minecraft:cow','minecraft:wolf'])assert.equal((await act({mob},`exclude-${mob}`)).result.code,'unsupported');
 await reset();await rcon.run('fill 3 77 -4 3 80 4 stone');await until(()=>bot.blockAt(at(3,78,0))?.name==='stone');
 const behind=await health();assert.notEqual((await act({mob:'minecraft:zombie',kill:false},'mobile-wall')).result.status,'done');assert.equal(await health(),behind);
 await rcon.run('fill 3 77 -4 3 80 4 air');await until(()=>bot.blockAt(at(3,78,0))?.name==='air');
 console.log('PASS mobile named/player/passive/pet exclusions and native LOS');
 for(const fault of ['policy','stop','deadline','name','replace']) {
  await reset();const before=await health(),write=bot._client.write;let armed=false,stop;
  try {
   bot._client.write=function(name,p){const r=write.call(this,name,p);
    if(!armed&&['position','position_look'].includes(name)&&bot.entity.position.distanceTo(at(.5))>.1){armed=true;
     if(fault==='policy')policy='not_in_claim';
     if(fault==='stop')stop=client.act('mc.stop',body,{},{id:`mobile-stop-${++serial}`});
     if(fault==='name')rcon.run('data merge entity @e[type=zombie,tag=mobile-proof,limit=1] {CustomName:\'{"text":"NowProtected"}\'}').catch(()=>{});
     if(fault==='replace'){const e=Object.values(bot.entities).find(e=>e.name==='zombie');bot.entities[e.id]={...e};}
    }return r;};
   const r=await act({mob:'minecraft:zombie',kill:false},`moving-${fault}`,fault==='deadline'?1:10);console.log('moving fault',fault,JSON.stringify(r),bot.entity.position);
   assert(armed);assert.notEqual(r.result.status,'done');assert.equal(await health(),before);if(stop)assert.equal((await stop).result.code,'stopped');if(fault==='deadline')assert.equal(r.result.code,'deadline');
  } finally {bot._client.write=write;policy=true;}
 }
 console.log('PASS policy/Stop/deadline/name/replacement during actual sent approach: no damage');
 await reset();const attack=bot.attack;const before=await health();
 try {bot.attack=function(...a){policy='not_in_claim';return attack.apply(this,a);};assert.notEqual((await act({mob:'minecraft:zombie',kill:false},'mobile-final-revoke')).result.status,'done');assert.equal(await health(),before);}finally{bot.attack=attack;policy=true;}
 await reset();const again=await act({mob:'minecraft:zombie',kill:false},'mobile-reuse');assert.equal(again.result.code,'attacked',JSON.stringify(again));assert.deepEqual(client.violations,[]);
 console.log('PASS final native attack fence, cleanup and fresh approach reuse');
} finally {
 client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});owner?.quit();
 if(rcon){await rcon.run('kill @e[type=zombie]').catch(()=>{});await rcon.run('gamerule doDaylightCycle true').catch(()=>{});await rcon.close();}
}
