// Physical proof restricted to an explicitly owned disposable loopback server.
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
 observer=await joinOwner({port:+process.env.MC_PORT,username:'CraftOwner'});
 await rcon.run('gamemode creative CraftOwner');await rcon.run('gamerule doMobSpawning false');
 let policy=true,bot;
 const survivalOps=process.argv.includes('--all-supported')?['mc.smelt','mc.craft','mc.till_sow','mc.harvest','mc.attack','mc.eat','mc.torch','mc.sleep','mc.explore']:['mc.craft'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'CraftProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];return createBodyBridge(...a);}});
 await rcon.run('fill -3 76 -3 5 76 3 stone');await rcon.run('fill -3 77 -3 5 80 3 air');
 await rcon.run('tp CraftOwner 0.5 77 3.5');await rcon.run('tp CraftProof 0.5 77 0.5');await rcon.run('gamemode survival CraftProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;
 for(const op of survivalOps)assert(appeared.params.data.capabilities.ops.includes(op));assert.equal(appeared.params.data.capabilities.ops.includes('mc.smelt'),survivalOps.includes('mc.smelt'));
 await client.next(m=>m.method==='mc.state');
 const reset=async(name='oak_log',count=3)=>{
  await rcon.run('clear CraftProof');await until(()=>bot.inventory.items().length===0&&!bot.inventory.selectedItem);
  await rcon.run(`item replace entity CraftProof inventory.0 with ${name} ${count}`);
  await bot.waitForTicks(3); // Observe fresh gravity/teleport settlement after native cleanup.
  await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo(new bot.entity.position.constructor(.5,77,.5))<1e-6&&bot.inventory.slots[9]?.name===name&&bot.inventory.slots[9]?.count===count);
 };
 const args={item:'minecraft:oak_planks',count:5};
 await reset();const request={id:'native-craft',deadline_s:10};
 const r=await client.act('mc.craft',body,args,request);assert.equal(r.result.code,'crafted',JSON.stringify(r));assert.deepEqual(r.result.evidence,{item:args.item,count:8});
 assert.match(await rcon.run('clear CraftProof oak_planks 0'),/8/);assert.match(await rcon.run('clear CraftProof oak_log 0'),/1/);
 assert.deepEqual(await client.act('mc.craft',body,args,request),r);assert(!bot.inventory.selectedItem);assert(bot.inventory.slots.slice(0,5).every(s=>!s));
 await reset('oak_planks',4);const sticks=await client.act('mc.craft',body,{item:'minecraft:stick',count:5},{id:'sticks',deadline_s:10});assert.equal(sticks.result.code,'crafted',JSON.stringify(sticks));assert.equal(sticks.result.evidence.count,8);assert.match(await rcon.run('clear CraftProof stick 0'),/8/);
 console.log('PASS native craft: pinned 2x2 log/planks and sticks, output rounding, authoritative grid/cursor and material deltas, independent RCON, immutable replay');
 await reset('cobblestone',8);const refused=await client.act('mc.craft',body,{item:'minecraft:furnace',count:1},{id:'no-hidden-table'});assert.equal(refused.result.code,'unsupported');assert.match(await rcon.run('clear CraftProof cobblestone 0'),/8/);
 await reset();const craft=bot.craft;
 for(const mode of ['policy','stop','deadline']){
  let stop;
  try{bot.craft=async function(...a){if(mode==='policy')policy='not_in_claim';if(mode==='stop')stop=client.act('mc.stop',body,{},{id:'stop-craft'});if(mode==='deadline')await new Promise(r=>setTimeout(r,1100));return craft.apply(this,a);};
   const result=await client.act('mc.craft',body,args,{id:`cancel-${mode}`,deadline_s:mode==='deadline'?1:10});assert.notEqual(result.result.status,'done',JSON.stringify(result));
   if(mode==='stop'){assert(stop,JSON.stringify(result));assert.equal((await stop).result.code,'stopped');assert.equal(result.result.code,'stopped');}if(mode==='deadline')assert.equal(result.result.code,'deadline');
   assert.match(await rcon.run('clear CraftProof oak_log 0'),/3/);assert(!bot.inventory.selectedItem);assert(bot.inventory.slots.slice(0,5).every(s=>!s));
  }finally{bot.craft=craft;policy=true;}
  await bot.waitForTicks(3);await until(()=>bot.entity.onGround);
 }
 const write=bot._client.write;
 for(const slot of [9,4,0])for(const mode of ['policy','stop','deadline']){
  await reset();let armed=false,stop;
  try{bot._client.write=function(name,p){const r=write.call(this,name,p);if(!armed&&name==='window_click'&&p.mode===0&&p.slot===slot){armed=true;
    if(mode==='policy')policy='not_in_claim';
    if(mode==='stop')stop=client.act('mc.stop',body,{},{id:`stop-mid-${slot}`});
    if(mode==='deadline')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2100);
   }return r;};
   const r=await client.act('mc.craft',body,args,{id:`mid-click-${slot}-${mode}`,deadline_s:mode==='deadline'?2:10});assert(armed,JSON.stringify(r));assert.notEqual(r.result.status,'done',JSON.stringify(r));
   if(mode==='stop'){assert.equal((await stop).result.code,'stopped');assert.equal(r.result.code,'stopped');}if(mode==='deadline')assert.equal(r.result.code,'deadline');
   assert(!bot.inventory.selectedItem);assert(bot.inventory.slots.slice(0,5).every(s=>!s));
   assert.match(await rcon.run('clear CraftProof oak_log 0'),new RegExp(slot===0?'2':'3'));
   if(slot===0)assert.match(await rcon.run('clear CraftProof oak_planks 0'),/4/);
  }finally{bot._client.write=write;policy=true;}await bot.waitForTicks(3);await until(()=>bot.entity.onGround);
 }
 console.log('PASS native craft: policy/Stop/deadline after real cursor pickup, grid input and result pickup returns native unfinished materials without success');
 await reset();
 const reuse=await client.act('mc.craft',body,args,{id:'craft-reuse',deadline_s:10});assert.equal(reuse.result.code,'crafted',JSON.stringify(reuse));assert.deepEqual(client.violations,[]);
 console.log('PASS native craft: absent table/dependency authority, pre-click policy/Stop/deadline, native cleanup and real actor reuse');
}finally{client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();if(rcon)await rcon.close();}
