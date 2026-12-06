// Privileged fixture setup/readback; all tested crafting uses the real wire/body.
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
let rcon,owner,lifecycle,endpoint,client;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 const {notePlaced}=await import(pathToFileURL(resolve(process.env.COWORLD_DIR,'bot/rails.js')));
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 owner=await joinOwner({port:+process.env.MC_PORT,username:'TableOwner'});
 await rcon.run('gamemode creative TableOwner');await rcon.run('gamerule doMobSpawning false');
 let bot,nativeControl,policy=true;
 const survivalOps=['mc.craft','mc.smelt','mc.till_sow','mc.harvest','mc.attack','mc.eat','mc.torch','mc.sleep','mc.explore'];
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'TableProof'},ownerUuid:owner.bot.player.uuid,upstream,
  events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps,survivalProfiles:['craft-table-v2'],authorize:req=>req.method==='mc.stop'?true:policy},
  {createBridge:async(...a)=>{bot=a[0];nativeControl=bot.setControlState.bind(bot);return createBodyBridge(...a);}});
 await rcon.run('fill -3 76 -3 5 76 3 stone');await rcon.run('fill -3 77 -3 5 80 3 air');
 await rcon.run('tp TableOwner 0.5 77 3.5');await rcon.run('tp TableProof 0.5 77 0.5');await rcon.run('gamemode survival TableProof');
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>lifecycle.createSession()});
 client=new Connector({url:endpoint.url,token});await client.connect();const body=(await client.next(m=>m.method==='body.appeared')).params.body;await client.next(m=>m.method==='mc.state');
 const table=new bot.entity.position.constructor(2,77,0);
 await rcon.run('setblock 2 77 0 crafting_table');await until(()=>bot.blockAt(table)?.name==='crafting_table');notePlaced(bot,table);
 const reset=async(material,count,sticks=0)=>{
  await rcon.run('clear TableProof');await until(()=>bot.inventory.items().length===0&&!bot.inventory.selectedItem);
  await rcon.run(`item replace entity TableProof inventory.0 with ${material} ${count}`);
  if(sticks)await rcon.run(`item replace entity TableProof inventory.1 with stick ${sticks}`);
  await bot.waitForTicks(3);await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo(new bot.entity.position.constructor(.5,77,.5))<1e-6&&bot.inventory.slots[9]?.name===material&&bot.inventory.slots[9]?.count===count&&(!sticks||bot.inventory.slots[10]?.count===sticks));
 };
 const fault=process.argv.find(a=>a.startsWith('--fault='))?.slice(8);
 if(fault){
  if(!['policy','stop','deadline','held','sneak'].includes(fault))throw new Error('unknown table fault');
  const at=Number(process.argv.find(a=>a.startsWith('--at='))?.slice(5)??10);
  if(![10,1,0].includes(at))throw new Error('unknown native table fault slot');
  await reset('oak_planks',3,2);let armed=false,stop,nativeEffects=0;
  const write=bot._client.write,getControlState=bot.getControlState;
  bot._client.write=function(name,p){const answer=write.call(this,name,p);
   if(name==='block_place'||name==='window_click'&&p.slot>=0)nativeEffects++;
   if(!armed&&name==='window_click'&&p.mode===0&&p.slot===at){armed=true;
    if(fault==='policy')policy=false;
    if(fault==='stop')stop=client.act('mc.stop',body,{},{id:'table-stop'}).catch(e=>({error:e.message}));
    if(fault==='deadline')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10100);
   }return answer;};
  const lookAt=bot.lookAt;
  if(['held','sneak'].includes(fault))bot.lookAt=async function(...a){const r=await lookAt.apply(this,a);if(!armed){armed=true;if(fault==='held')await rcon.run('item replace entity TableProof hotbar.0 with dirt 1');else nativeControl('sneak',true);await bot.waitForTicks(2);}return r;};
  const r=await client.act('mc.craft',body,{item:'minecraft:wooden_pickaxe',count:1},{id:`table-fault-${fault}-${at}`,deadline_s:fault==='deadline'?10:15}).catch(e=>({error:e.message}));
  assert(armed,JSON.stringify(r));assert.notEqual(r.result?.status,'done',JSON.stringify(r));if(stop){const stopped=await stop;assert(stopped.result?.code==='stopped'||/closed \(1011\)/.test(stopped.error??''),JSON.stringify(stopped));}
  bot.lookAt=lookAt;policy=true;bot.getControlState=getControlState;bot.clearControlStates();
  assert(!bot.currentWindow);assert(!bot.inventory.selectedItem);assert(bot.inventory.slots.slice(0,9).every(s=>!s));
  const afterResult=at===0&&!['held','sneak'].includes(fault);
  assert.match(await rcon.run('clear TableProof oak_planks 0'),afterResult?/No items/:/3/);
  assert.match(await rcon.run('clear TableProof stick 0'),afterResult?/No items/:/2/);
  if(afterResult)assert.match(await rcon.run('clear TableProof wooden_pickaxe 0'),/1/);
  console.log(`PASS table ${fault} at native slot ${at}: no success, authoritative cursor/grid cleanup, independent RCON material conservation`);
  if(['held','sneak'].includes(fault)){assert.equal(nativeEffects,0);assert.match(await rcon.run('execute if block 2 77 0 crafting_table'),/Test passed/);assert.match(await rcon.run('execute if block 2 78 0 air'),/Test passed/);}
  await assert.rejects(createBodyBridge(bot,upstream,{events:{drain:()=>[],snapshot:()=>({events:[],chat:[]})}},{survivalOps}),e=>e.code==='cleanup_failed');
  const effects=nativeEffects;await new Promise(r=>setTimeout(r,500));assert.equal(nativeEffects,effects);
  console.log(`PASS table actor permanently retired after interrupted native execution (${fault})`);
  bot._client.write=write;
 }
 let i=0;
 for(const [tier,material] of fault?[]:[['wooden','oak_planks'],['stone','cobblestone'],['iron','iron_ingot'],['golden','gold_ingot'],['diamond','diamond']])for(const [tool,n,s] of [['pickaxe',3,2],['axe',3,2],['shovel',1,2],['hoe',2,2],['sword',2,1]]){
  await reset(material,n,s);const item=`${tier}_${tool}`,args={item:`minecraft:${item}`,count:1},options={id:`tool-${i++}`,deadline_s:15};
  const r=await client.act('mc.craft',body,args,options);assert.equal(r.result?.code,'crafted',JSON.stringify(r));assert.deepEqual(r.result.evidence,{item:args.item,count:1});
  assert.match(await rcon.run(`clear TableProof ${item} 0`),/1/);assert.match(await rcon.run(`clear TableProof ${material} 0`),/No items/);assert.match(await rcon.run('clear TableProof stick 0'),/No items/);
  assert.deepEqual(await client.act('mc.craft',body,args,options),r);assert(!bot.currentWindow);assert(!bot.inventory.selectedItem);assert(bot.inventory.slots.slice(0,9).every(s=>!s));
  console.log(`PASS table ${item}: native output, exact materials, independent RCON, empty cursor/grid, immutable replay`);
 }
 for(const [item,material] of fault?[]:[['furnace','cobblestone'],['chest','oak_planks']]){
  await reset(material,8);const r=await client.act('mc.craft',body,{item:`minecraft:${item}`,count:1},{id:item,deadline_s:15});assert.equal(r.result?.code,'crafted',JSON.stringify(r));assert.match(await rcon.run(`clear TableProof ${item} 0`),/1/);console.log(`PASS table ${item}: native output and RCON`);
 }
 assert.deepEqual(client.violations,[]);
}finally{client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});owner?.quit();if(rcon)await rcon.close();}
