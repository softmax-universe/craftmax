// Owned loopback qualification: pinned player places its own bed, then sleeps.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { Connector } from '../src/client.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
import { createPlayerLifecycle } from '../../client-adapter/player.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
if(process.env.CRAFTMAX_CLIENT_SURVIVAL!=='yes'||process.env.MC_HOST!=='127.0.0.1')throw new Error('owned disposable loopback fixture required');
const until=async fn=>{for(let i=0;i<300;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw new Error('native convergence timed out');};
let rcon,observer,lifecycle,endpoint,client,nativeBot,bridge;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'SleepOwner'});
 await rcon.run('gamemode spectator SleepOwner');
 let policy=true;
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'SleepProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps:['mc.sleep'],authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{nativeBot=a[0];bridge=await createBodyBridge(...a);const run=bridge.runSleep;bridge.runSleep=async function(...args){try{return await run.apply(this,args);}catch(e){console.error('SLEEP ERROR',e.code,e.message);throw e;}};return bridge;}});
 await rcon.run('gamemode survival SleepProof');await rcon.run('clear SleepProof');
 await rcon.run('fill -4 76 -4 4 76 4 stone');await rcon.run('fill -4 77 -4 4 79 4 air');
 await rcon.run('kill @e[type=item,x=-4,y=76,z=-4,dx=8,dy=6,dz=8]');
 await rcon.run('tp SleepProof 0.5 77 0.5');await rcon.run('difficulty peaceful');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared');const body=appeared.params.body;await client.next(m=>m.method==='mc.state');
 assert(appeared.params.data.capabilities.ops.includes('mc.sleep'));
 assert(!appeared.params.data.capabilities.ops.includes('mc.torch'));
 await rcon.run('item replace entity SleepProof hotbar.0 with minecraft:red_bed 1');
 await until(()=>nativeBot.inventory.slots[36]?.name==='red_bed'&&nativeBot.entity.onGround);
 // Fixture arrangement uses a REAL pinned place action: no forged ownership ledger.
 const bed={x:1,y:77,z:0};const placed=await bridge.port.run('fixture-own-bed','mc.place',{...bed,block:'red_bed'},{deadline_s:10});
 assert.equal(placed.status,'done',JSON.stringify(placed));
 assert.match(await rcon.run(`execute if block ${bed.x} ${bed.y} ${bed.z} red_bed`),/Test passed/);
 nativeBot.setQuickBarSlot(1);await until(()=>!nativeBot.heldItem);
 await rcon.run('gamerule playersSleepingPercentage 100');await rcon.run('time set night');
 const req={id:'native-sleep',deadline_s:20};
 const slept=await client.act('mc.sleep',body,bed,req);
 assert.equal(slept.result.code,'slept',JSON.stringify(slept));assert.deepEqual(slept.result.evidence,{slept:true});
 assert.equal(nativeBot.isSleeping,false);assert.deepEqual(await client.act('mc.sleep',body,{},req),slept);
 const daytime=await rcon.run('time query daytime');assert(+daytime.match(/(\d+)\D*$/)?.[1]<12000,daytime);
 console.log('PASS native sleep: pinned own-bed placement; own native sleep+wake; server sunrise; replay');
 await rcon.run('tp SleepProof 0.5 77 0.5');await until(()=>nativeBot.entity.onGround&&nativeBot.entity.position.distanceTo(new nativeBot.entity.position.constructor(0.5,77,0.5))<.1);
 nativeBot.setQuickBarSlot(8);await until(()=>!nativeBot.heldItem);
 await rcon.run('time set day');
 const day=await client.act('mc.sleep',body,bed,{id:'day',deadline_s:5});assert.equal(day.result.code,'not_night',JSON.stringify(day));
 await rcon.run('tp SleepProof 0.5 77 0.5');await until(()=>nativeBot.entity.onGround&&nativeBot.entity.position.distanceTo(new nativeBot.entity.position.constructor(0.5,77,0.5))<.1);
 await rcon.run('gamerule playersSleepingPercentage 101');await rcon.run('time set night');await new Promise(r=>setTimeout(r,500));
 nativeBot.setQuickBarSlot(8);await until(()=>!nativeBot.heldItem);
 const pending=client.act('mc.sleep',body,bed,{id:'sleep-stop',deadline_s:20});pending.catch(()=>{});
 await until(()=>nativeBot.isSleeping===true);
 const stop=await client.act('mc.stop',body,{}, {id:'stop-sleep'});
 assert.equal(stop.result.code,'stopped',JSON.stringify(stop));assert.equal((await pending).result.code,'stopped');assert.equal(nativeBot.isSleeping,false);
 console.log('PASS native sleep: daylight refusal; Stop releases actual sleeping pose before acknowledgement');
 await rcon.run('tp SleepProof 0.5 77 0.5');await new Promise(r=>setTimeout(r,500));
 const revoked=client.act('mc.sleep',body,bed,{id:'sleep-revoke',deadline_s:20});revoked.catch(()=>{});await until(()=>nativeBot.isSleeping===true);policy='not_in_claim';
 assert.notEqual((await revoked).result.status,'done');assert.equal(nativeBot.isSleeping,false);policy=true;
 await rcon.run('tp SleepProof 0.5 77 0.5');await new Promise(r=>setTimeout(r,500));
 const timed=await client.act('mc.sleep',body,bed,{id:'sleep-deadline',deadline_s:1});
 assert.equal(timed.result.status,'timed_out',JSON.stringify(timed));assert.equal(timed.result.code,'deadline');assert.equal(nativeBot.isSleeping,false);
 console.log('PASS native sleep: policy revocation and deadline await authoritative wake; actor safely reusable');
 assert.deepEqual(client.violations,[]);
} finally {client?.close();try{await endpoint?.close();}finally{await lifecycle?.close();observer?.quit();rcon?.close();}}
