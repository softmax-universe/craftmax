// Real native merchant proof; RCON prepares and independently reads the fixture.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { Connector } from '../src/client.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
import { createPlayerLifecycle } from '../../client-adapter/player.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
if(process.env.CRAFTMAX_CLIENT_TRADE!=='yes'||process.env.MC_HOST!=='127.0.0.1')throw new Error('owned loopback fixture required');
const until=async f=>{for(let i=0;i<200;i++){if(await f())return;await new Promise(r=>setTimeout(r,50));}throw new Error('native observations did not converge');};
let rcon,observer,lifecycle,endpoint,client,bot;let policy=true;
const discounted=process.argv.includes('--discounted'),carried=discounted?2:8;
try{
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'ClientOwner'});
 await rcon.run('gamemode creative ClientOwner');await rcon.run('tp ClientOwner 8.5 77 8.5');
 await rcon.run('fill -4 76 -4 4 76 4 stone');await rcon.run('fill -4 77 -4 4 81 4 air');
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'ClientProof'},ownerUuid:observer.bot.player.uuid,upstream,events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps:['mc.trade'],authorize:req=>req.method==='mc.stop'?true:policy},{createBridge:async(...a)=>{bot=a[0];return createBodyBridge(...a);}});
 await rcon.run('tp ClientProof 0.5 77 0.5');await rcon.run('gamemode survival ClientProof');await rcon.run('clear ClientProof');
 await rcon.run(`summon villager 2.5 77 0.5 {Tags:["merchant-proof"],NoAI:1b,Invulnerable:1b,VillagerData:{profession:"minecraft:farmer",level:2,type:"minecraft:plains"},Offers:{Recipes:[{buy:{id:"minecraft:emerald",count:${discounted?4:2}},sell:{id:"minecraft:bread",count:3},uses:0,maxUses:10,priceMultiplier:0.0f,demand:0,specialPrice:0}]}}`);
 await rcon.run(`item replace entity ClientProof inventory.0 with emerald ${carried}`);
 if(discounted)await rcon.run('effect give ClientProof minecraft:hero_of_the_village 120 4 true');
 const session=await lifecycle.createSession();
 await until(()=>bot.inventory.slots[9]?.count===carried&&bot.entity.onGround&&Object.values(bot.entities).some(e=>e.name==='villager'));
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>session});client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared');const body=appeared.params.body;assert(appeared.params.data.capabilities.ops.includes('mc.trade'));await client.next(m=>m.method==='mc.state');
 const listed=await client.act('mc.trade',body,{mode:'list'},{id:'list',deadline_s:10});
 assert.equal(listed.result.code,'traded',JSON.stringify(listed));assert.deepEqual(listed.result.evidence.delta,[]);
 const expected=listed.result.evidence.offers[0];assert.deepEqual(expected.give,[{item:'minecraft:emerald',count:2}]);assert.deepEqual(expected.get,{item:'minecraft:bread',count:3});
 const args={mode:'buy',index:0,times:1,expected};
 const fault=process.argv.find(a=>a.startsWith('--fault='))?.slice(8);
 if(fault){
  assert(['policy','stop','deadline','offer'].includes(fault));
  let armed=false,stop,clicks=0;const write=bot._client.write;
  bot._client.write=function(name,p){
   if(!armed&&name==='window_click'&&p.slot===2){
    // Modern native select_trade auto-fills inputs on the server; its first
    // click is already the purchase. Fault after real autofill, BEFORE output.
    assert.equal(bot.currentWindow.slots[0]?.name,'emerald');
    assert(bot.currentWindow.slots[0].count>=2);
    armed=true;
    if(fault==='policy')policy='not_in_claim';
    if(fault==='stop')stop=session.act({jsonrpc:'2.0',id:'stop-trade',method:'mc.stop',params:{body,deadline_s:10,args:{}}}).catch(e=>e);
    if(fault==='deadline')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2100);
    if(fault==='offer')bot.currentWindow.trades[0].realPrice=4;
   }
   const result=write.call(this,name,p);if(name==='window_click'&&p.slot>=0)clicks++;return result;
  };
  const r=await client.act('mc.trade',body,args,{id:'fault-trade',deadline_s:fault==='deadline'?2:15}).catch(e=>({error:e.message}));
  assert(armed,JSON.stringify(r));assert.notEqual(r.result?.status,'done',JSON.stringify(r));if(stop)await stop;
  await assert.rejects(createBodyBridge(bot,upstream,{events:{drain:()=>[],snapshot:()=>({events:[],chat:[]})}},{survivalOps:['mc.trade']}),e=>e.code==='cleanup_failed');
  const sent=clicks;await new Promise(r=>setTimeout(r,500));assert.equal(clicks,sent,'no stale native click');
  assert.equal(bot.currentWindow,null);assert.equal(bot.inventory.selectedItem,null);
  assert.match(await rcon.run('clear ClientProof emerald 0'),/Found 8 matching/);
  assert.match(await rcon.run('clear ClientProof bread 0'),/No items/);
  console.log(`PASS native merchant ${fault}: native input autofill before output, no success, no later click, RCON unchanged stock, empty menu/cursor, permanent actor fence`);
 }else{
 const bought=await client.act('mc.trade',body,args,{id:'buy',deadline_s:10});assert.equal(bought.result.code,'traded',JSON.stringify(bought));
 assert.deepEqual(bought.result.evidence.delta,[{item:'minecraft:bread',count:3},{item:'minecraft:emerald',count:-2}]);
 if(discounted)assert.match(await rcon.run('clear ClientProof emerald 0'),/No items/);
 else assert.match(await rcon.run('execute if data entity ClientProof Inventory[{id:"minecraft:emerald",count:6}]'),/Test passed/);
 assert.match(await rcon.run('execute if data entity ClientProof Inventory[{id:"minecraft:bread",count:3}]'),/Test passed/);
 assert.deepEqual(await client.act('mc.trade',body,args,{id:'buy',deadline_s:10}),bought);
 policy='not_in_claim';assert.equal((await client.act('mc.trade',body,{mode:'list'},{id:'denied'})).result.code,'not_in_claim');policy=true;
 assert.equal(bot.currentWindow,null);assert.equal(bot.inventory.selectedItem,null);assert.deepEqual(client.violations,[]);
 console.log('PASS native merchant: visible real offers, one purchase, authoritative whole-inventory delta, RCON stock/counts, replay, policy refusal, empty cursor/menu');
 }
 console.log(`Upstream ${upstream.commit}`);
}finally{client?.close();try{await endpoint?.close().catch(e=>{if(e.code!=='cleanup_failed')throw e;});}finally{await lifecycle?.close().catch(e=>{if(e.code!=='cleanup_failed')throw e;});observer?.quit();rcon?.close();}}
