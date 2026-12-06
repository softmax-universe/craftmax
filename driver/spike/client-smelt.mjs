// Privileged setup/readback only on an explicitly owned disposable Paper.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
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
 const {notePlaced}=await import(pathToFileURL(resolve(process.env.COWORLD_DIR,'bot/rails.js')));
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'SmeltOwner'});
 await rcon.run('gamemode creative SmeltOwner');await rcon.run('gamerule doMobSpawning false');
 let bot,bridge,policy=true;
 const survivalOps=process.argv.includes('--all-supported')?['mc.craft','mc.smelt','mc.till_sow','mc.harvest','mc.attack','mc.eat','mc.torch','mc.sleep','mc.explore']:['mc.smelt'];
 const expanded=process.argv.includes('--expanded');
 const survivalProfiles=expanded?['smelt-inputs-v2']:[];
 const selectedInput=process.argv.find(a=>a.startsWith('--input='))?.slice(8)??'raw_iron';
 const selectedOutput={raw_iron:'iron_ingot',sand:'glass',beef:'cooked_beef'}[selectedInput];
 if(!selectedOutput)throw new Error('unsupported fault fixture input');
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'SmeltProof'},ownerUuid:observer.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,survivalProfiles,authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];bridge=await createBodyBridge(...a);return bridge;}});
 await rcon.run('fill -3 76 -3 5 76 3 stone');await rcon.run('fill -3 77 -3 5 80 3 air');
 await rcon.run('tp SmeltOwner 0.5 77 3.5');await rcon.run('tp SmeltProof 0.5 77 0.5');await rcon.run('gamemode survival SmeltProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;
 for(const op of survivalOps)assert(appeared.params.data.capabilities.ops.includes(op));await client.next(m=>m.method==='mc.state');
 const furnace=new bot.entity.position.constructor(2,77,0);
 const reset=async(input='raw_iron',count=2)=>{
  await rcon.run('clear SmeltProof');await until(()=>bot.inventory.items().length===0&&!bot.inventory.selectedItem);
  await rcon.run('setblock 2 77 0 air');await rcon.run('setblock 2 77 0 furnace[facing=west]');
  await until(()=>bot.blockAt(furnace)?.name==='furnace');notePlaced(bot,furnace);
  await rcon.run(`item replace entity SmeltProof inventory.0 with ${input} ${count}`);
  await rcon.run('item replace entity SmeltProof inventory.1 with coal 1');
  // Previous native cleanup clears velocity. Mineflayer's next gravity tick
  // can report onGround=false at unchanged coordinates; observe fresh physics
  // before admitting another stationary act, not the previous tick's flag.
  await bot.waitForTicks(3);
  await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo(new bot.entity.position.constructor(.5,77,.5))<1e-6&&bot.inventory.slots[9]?.name===input&&bot.inventory.slots[9]?.count===count&&bot.inventory.slots[10]?.name==='coal');
 };
 await reset(selectedInput);
 const request={id:'native-smelt',deadline_s:40},args={item:`minecraft:${selectedInput}`,count:2};
 const fault=process.argv.find(a=>a.startsWith('--fault='))?.slice(8);
 if(fault){
  let armed=false,stop;const write=bot._client.write;let clicks=0;
  bot._client.write=function(name,p){const result=write.call(this,name,p);if(name==='window_click'&&p.slot>=0){clicks++;if(!armed){armed=true;if(fault==='policy')policy='not_in_claim';if(fault==='stop')stop=client.act('mc.stop',body,{},{id:'stop-smelt'}).catch(e=>e);if(fault==='deadline')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2100);}}return result;};
  const r=await client.act('mc.smelt',body,args,{id:'fault-smelt',deadline_s:fault==='deadline'?2:30}).catch(e=>({error:e.message}));
  assert(armed,JSON.stringify(r));assert.notEqual(r.result?.status,'done',JSON.stringify(r));if(stop)await stop;
  await assert.rejects(createBodyBridge(bot,upstream,{events:{drain:()=>[],snapshot:()=>({events:[],chat:[]})}},{survivalOps}),e=>e.code==='cleanup_failed');
  const sent=clicks;await new Promise(r=>setTimeout(r,500));assert.equal(clicks,sent);assert(!bot.currentWindow);assert(!bot.inventory.selectedItem);
  assert.match(await rcon.run(`clear SmeltProof ${selectedInput} 0`),/2/);assert.match(await rcon.run('clear SmeltProof coal 0'),/1/);
  console.log(`PASS native smelt ${fault}: after real source pickup no success, actual cursor returned, RCON materials intact, permanent actor fence and no later clicks`);
 } else {
 const r=await client.act('mc.smelt',body,args,request);assert.equal(r.result?.code,'smelted',JSON.stringify(r));assert.deepEqual(r.result.evidence,{item:`minecraft:${selectedOutput}`,count:2});
 assert.match(await rcon.run(`clear SmeltProof ${selectedOutput} 0`),/2/);assert.match(await rcon.run('data get block 2 77 0 Items'),/\[\]/);
 assert.deepEqual(await client.act('mc.smelt',body,args,request),r);assert(!bot.inventory.selectedItem);assert(!bot.currentWindow);
 console.log('PASS native smelt: pinned ore/coal furnace, actual output+material deltas, independent RCON empty furnace, immutable replay');
 await reset(selectedInput);policy='not_in_claim';const refused=await client.act('mc.smelt',body,args,{id:'denied-smelt',deadline_s:30});assert.equal(refused.result.code,'not_in_claim');policy=true;
 assert.match(await rcon.run(`clear SmeltProof ${selectedInput} 0`),/2/);assert.match(await rcon.run('clear SmeltProof coal 0'),/1/);
 assert.deepEqual(client.violations,[]);console.log('PASS native smelt: policy refusal leaves carried materials unchanged');
 const cases=[['raw_gold','gold_ingot'],['raw_copper','copper_ingot']];
 if(expanded)cases.push(['sand','glass'],['cobblestone','stone'],['stone','smooth_stone'],['clay_ball','brick'],['clay','terracotta'],['beef','cooked_beef'],['porkchop','cooked_porkchop'],['chicken','cooked_chicken'],['mutton','cooked_mutton'],['rabbit','cooked_rabbit'],['cod','cooked_cod'],['salmon','cooked_salmon'],['potato','baked_potato']);
 for(const [input,output] of cases){
  await reset(input,1);const r=await client.act('mc.smelt',body,{item:`minecraft:${input}`,count:1},{id:`native-${input}`,deadline_s:30});
  assert.equal(r.result?.code,'smelted',JSON.stringify(r));assert.deepEqual(r.result.evidence,{item:`minecraft:${output}`,count:1});assert.match(await rcon.run(`clear SmeltProof ${output} 0`),/1/);assert.match(await rcon.run('data get block 2 77 0 Items'),/\[\]/);
  assert.match(await rcon.run(`clear SmeltProof ${input} 0`),/No items/);assert.match(await rcon.run('clear SmeltProof coal 0'),/No items/);
  console.log(`PASS native smelt ${input}: actual ${output}, independent RCON and empty furnace`);
 }
 }
} finally {client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();if(rcon)await rcon.close();}
