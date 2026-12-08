// Disposable native gate/portal proof: RCON arranges/reads, never performs tested acts.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {joinOwner} from '../src/owner.mjs';
import {Rcon} from '../src/rcon.mjs';
import {Connector} from '../src/client.mjs';
import {loadUpstream} from '../../client-adapter/upstream.mjs';
import {createBodyBridge} from '../../client-adapter/body-bridge.mjs';
import {createPlayerLifecycle} from '../../client-adapter/player.mjs';
import {startEndpoint} from '../../client-adapter/endpoint.mjs';
import {portalCells} from '../../client-adapter/survival-interact.mjs';
if(process.env.CRAFTMAX_CLIENT_INTERACT!=='yes'||process.env.MC_HOST!=='127.0.0.1')throw new Error('owned disposable loopback required');
const until=async f=>{for(let i=0;i<200;i++){if(await f())return;await new Promise(r=>setTimeout(r,50));}throw new Error('native observation did not converge');};
let rcon,observer,lifecycle,endpoint,client,bot;let policy=true;
try {
 const upstream=await loadUpstream(process.env.COWORLD_DIR);
 rcon=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
 observer=await joinOwner({port:+process.env.MC_PORT,username:'ClientOwner'});
 await rcon.run('gamemode creative ClientOwner');await rcon.run('tp ClientOwner 9.5 77 9.5');
 await rcon.run('gamerule doMobSpawning false');await rcon.run('gamerule doDaylightCycle false');await rcon.run('time set day');
 await rcon.run('fill -4 76 -4 6 76 6 stone');await rcon.run('fill -4 77 -4 6 82 6 air');
 lifecycle=await createPlayerLifecycle({connection:{host:'127.0.0.1',port:+process.env.MC_PORT,username:'ClientProof'},ownerUuid:observer.bot.player.uuid,upstream,events:{dead:false,drain:()=>[],snapshot:()=>({events:[],chat:[]})},survivalOps:['mc.interact','mc.ignite'],authorize:req=>req.method==='mc.stop'?true:policy},{createBridge:async(...a)=>{bot=a[0];const bridge=await createBodyBridge(...a),run=bridge.runInteract;bridge.runInteract=async function(...args){try{return await run.apply(this,args);}catch(e){console.error('native executor:',e);throw e;}};return bridge;}});
 await rcon.run('tp ClientProof 1.5 77 2.5');await rcon.run('gamemode survival ClientProof');await rcon.run('clear ClientProof');
 const session=await lifecycle.createSession();
 for(const key of ['announce','act']){const original=session[key];session[key]=function(...args){try{const value=original.apply(this,args);return value?.catch?value.catch(e=>{console.error(`native ${key}:`,e);throw e;}):value;}catch(e){console.error(`native ${key}:`,e);throw e;}};}
 await until(()=>bot.entity.onGround&&bot.entity.position.distanceTo({x:1.5,y:77,z:2.5})<.001);
 await bot.waitForTicks(5);
 const token=randomBytes(32).toString('hex');endpoint=await startEndpoint({token,createSession:()=>session});client=new Connector({url:endpoint.url,token});await client.connect();
 const appeared=await client.next(m=>m.method==='body.appeared'),body=appeared.params.body;await client.next(m=>m.method==='mc.state');
 for(const op of ['mc.interact','mc.ignite'])assert(appeared.params.data.capabilities.ops.includes(op));
 const gate={x:1,y:77,z:0};
 await rcon.run('setblock 1 77 0 oak_fence_gate[open=false,facing=north]');await until(()=>bot.blockAt(bot.entity.position.clone().set(1,77,0))?.name==='oak_fence_gate');
 for(const open of [true,true,false]){
  const id=`gate-${open}-${randomBytes(3).toString('hex')}`,args={...gate,open};
  const r=await client.act('mc.interact',body,args,{id,deadline_s:5});assert.equal(r.result.code,'interacted',JSON.stringify(r));assert.equal(r.result.evidence.open,open);
  assert.match(await rcon.run(`execute if block 1 77 0 oak_fence_gate[open=${open}]`),/Test passed/);
  await until(()=>observer.bot.blockAt(bot.entity.position.clone().set(1,77,0))?.getProperties().open===open);
  assert.deepEqual(await client.act('mc.interact',body,{...args,open:!open},{id,deadline_s:5}),r);
 }
 console.log('PASS native gate open/already-open/close, independent observer + RCON, immutable replay');
 const look=bot.lookAt;let stop;
 for(const fault of ['policy','stop','deadline']){
  let fired=false;
  try{bot.lookAt=async function(...a){if(!fired){fired=true;if(fault==='policy')policy='not_in_claim';if(fault==='stop')stop=session.act({jsonrpc:'2.0',id:'stop-gate',method:'mc.stop',params:{body,deadline_s:5,args:{}}});if(fault==='deadline')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1100);}return look.apply(this,a);};
   const r=await client.act('mc.interact',body,{...gate,open:true},{id:`gate-${fault}`,deadline_s:fault==='deadline'?1:5});assert.equal(r.result.code,{policy:'not_in_claim',stop:'stopped',deadline:'deadline'}[fault],JSON.stringify(r));if(stop)await stop;
   assert.match(await rcon.run('execute if block 1 77 0 oak_fence_gate[open=false]'),/Test passed/);
  }finally{bot.lookAt=look;policy=true;stop=null;}
 }
 console.log('PASS native gate final-look policy/Stop/deadline, no mutation and clean reuse');
 await rcon.run('setblock 1 77 0 air');await rcon.run('item replace entity ClientProof hotbar.1 with obsidian 10');await until(()=>bot.inventory.slots[37]?.name==='obsidian');
 // Every non-corner frame cell is placed by the tested mc.place act, bottom-up.
 const pos={x:1,y:77,z:0},shape=portalCells(pos,'x');
 const ordered=[...shape.frame].sort((a,b)=>a.y-b.y||a.x-b.x);
 // Bottom frame occupies floor cells: clear those two fixture cells first.
 for(const p of ordered.filter(p=>p.y===76)){await rcon.run(`setblock ${p.x} ${p.y-1} ${p.z} stone`);await rcon.run(`setblock ${p.x} ${p.y} ${p.z} air`);}
 await until(()=>ordered.every(p=>bot.blockAt(bot.entity.position.clone().set(p.x,p.y,p.z))?.name==='air'));
 // Disposable non-frame corner scaffolding supplies native side-face support.
 await rcon.run('setblock 0 80 0 stone');await rcon.run('setblock 3 80 0 stone');
 await until(()=>bot.blockAt(bot.entity.position.clone().set(0,80,0))?.name==='stone');
 for(const [i,p]of ordered.entries()){
  const r=await client.act('mc.place',body,{...p,block:'minecraft:obsidian'},{id:`frame-${i}`,deadline_s:8});assert.equal(r.result.code,'placed',JSON.stringify({p,r}));
  assert.match(await rcon.run(`execute if block ${p.x} ${p.y} ${p.z} obsidian`),/Test passed/);
 }
 assert.match(await rcon.run('clear ClientProof obsidian 0'),/No items/);
 await rcon.run('item replace entity ClientProof hotbar.1 with flint_and_steel');await until(()=>bot.inventory.slots[37]?.name==='flint_and_steel');
 const r=await client.act('mc.ignite',body,{...pos,axis:'x'},{id:'ignite',deadline_s:8});assert.equal(r.result.code,'ignited',JSON.stringify(r));
 for(const p of shape.interior){assert.match(await rcon.run(`execute if block ${p.x} ${p.y} ${p.z} nether_portal[axis=x]`),/Test passed/);await until(()=>observer.bot.blockAt(bot.entity.position.clone().set(p.x,p.y,p.z))?.name==='nether_portal');}
 assert.match(await rcon.run('data get entity ClientProof Inventory[{Slot:1b}].components."minecraft:damage"'),/1/);
 assert.deepEqual(await client.act('mc.ignite',body,{...pos,axis:'x'},{id:'ignite',deadline_s:8}),r);
 assert.deepEqual(client.violations,[]);
 console.log('PASS native portal: ten mc.place obsidian blocks, exact stock consumption, six server/observer portal cells, native flint damage and replay; Paper code unchanged');
 console.log(`Upstream ${upstream.commit}`);
}finally{client?.close();await endpoint?.close().catch(()=>{});await lifecycle?.close().catch(()=>{});observer?.quit();await rcon?.close();}
