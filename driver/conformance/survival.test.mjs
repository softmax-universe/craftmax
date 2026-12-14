// Owned disposable Paper: wire receipts, vanilla owner observations and RCON predicates.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {fixture,until,serverPos} from './fixture.mjs';
import {setBlock,setHand,blockViews,result,inventory} from './blocks-fixture.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??resolve(root,'driver/conformance/config.demo.json'),'utf8'));
const supported=['mc.torch','mc.harvest','mc.till_sow','mc.explore'];
const hazards=['mc.seal_liquid','mc.escape_liquid','mc.dig_down','mc.to_surface','mc.flee'];
const other=['mc.craft','mc.smelt','mc.attack','mc.eat','mc.sleep',...hazards];
const args={
 'mc.seal_liquid':{liquid:'lava',radius:2,block:'minecraft:dirt'},'mc.escape_liquid':{},'mc.dig_down':{dist:2},'mc.to_surface':{},'mc.flee':{dist:4},
 'mc.torch':{},'mc.harvest':{crop:'wheat',count:1},'mc.till_sow':{x:4,y:77,z:0,seed:'minecraft:wheat_seeds'},
 'mc.explore':{dir:'west',seconds:1,distance:16},'mc.craft':{item:'minecraft:stick',count:1},
 'mc.smelt':{item:'minecraft:raw_iron',count:1},'mc.attack':{mob:'minecraft:zombie'},'mc.eat':{},'mc.sleep':{},
};
function boot(enabled) {
 const env={...process.env};for(const op of hazards)env[`CRAFTMAX_${op.slice(3).toUpperCase()}`]='false';for(const op of supported)env[`CRAFTMAX_${op.slice(3).toUpperCase()}`]=String(enabled);
 assert.ok(config.restart?.stop && config.restart?.start,'explicit owned restart commands required');
 for(const cmd of [config.restart.stop,config.restart.start]) {
  const r=spawnSync(cmd[0],cmd.slice(1),{cwd:root,env,encoding:'utf8',timeout:180000});
  assert.equal(r.status,0,`${r.stdout}\n${r.stderr}`);
 }
}
test('T-CONF-survival: absent gates, real torch/farm/explore and no hostile capability on Paper',{timeout:480000},async t=>{
 t.after(()=>{
  const env={...process.env};
  for(const cmd of [config.restart.stop,config.restart.start]) {
   const r=spawnSync(cmd[0],cmd.slice(1),{cwd:root,env,encoding:'utf8',timeout:180000});assert.equal(r.status,0,`${r.stdout}\n${r.stderr}`);
  }
 });
 boot(false);
 await t.test('none advertised returns ordinary unsupported for every optional method',async t=>{
  const f=await fixture(t);
  for(const op of [...supported,...other]) {
   assert.ok(!f.data.capabilities.ops.includes(op));result(await f.c.act(op,f.body,args[op]),'rejected','unsupported');
  }
 });
 boot(true);
 await t.test('actual torch placement and no-op preserve inventory and replay',async t=>{
  const f=await fixture(t);for(const op of supported.filter(op=>op!=='mc.till_sow'))assert.ok(f.data.capabilities.ops.includes(op));
  assert.ok(!f.data.capabilities.ops.includes('mc.till_sow'));
  result(await f.c.act('mc.goto',f.body,{x:4,y:78,z:0,r:1}),'done','arrived');
  await setHand(f,'minecraft:torch',3);
  const first=await f.c.act('mc.torch',f.body,{}, {id:'torch-once'});
  const e=result(first,'done','lit');assert.equal(e.placed,true);await blockViews(f,e.pos,'minecraft:torch');
  await inventory(f,[{item:'minecraft:torch',count:2}]);
  assert.deepEqual(await f.c.act('mc.torch',f.body,{}, {id:'torch-once'}),first);
  assert.equal(result(await f.c.act('mc.torch',f.body,{}),'done','lit').placed,false);
  await inventory(f,[{item:'minecraft:torch',count:2}]);
  for(const op of other)result(await f.c.act(op,f.body,args[op]),'rejected','unsupported');
  await f.r.run('cmprotect survival-place-occupy');
  result(await f.c.act('mc.torch',f.body,{force:true}),'failed','interrupted');
  assert.match(await f.r.run('cmprotect status'),/survival:place:occupy/);
  await inventory(f,[{item:'minecraft:torch',count:2}]);
  assert.match(await f.r.run('execute at @e[tag=SurvivalCallbackProof,limit=1] if block ~ ~ ~ air'),/Test passed/);
  await f.r.run('kill @e[tag=SurvivalCallbackProof]');
  await f.r.run('cmprotect survival-place-deny');
  result(await f.c.act('mc.torch',f.body,{force:true}),'rejected','protected');
  await inventory(f,[{item:'minecraft:torch',count:2}]);
  await f.r.run('cmprotect survival-place-slow');
  result(await f.c.act('mc.torch',f.body,{force:true},{deadline_s:1}),'timed_out','deadline');
  await inventory(f,[{item:'minecraft:torch',count:2}]);
  await f.r.run('cmprotect survival-place-kill');
  result(await f.c.act('mc.torch',f.body,{force:true}),'cancelled','killed');
  assert.match(await f.r.run('cmprotect status'),/survival:place:kill/);
 });
 await t.test('golem tills with carried hoe/seeds and harvests ripe crops only',async t=>{
  const f=await fixture(t,{kind:'golem'});
  await setBlock(f,{x:3,y:78,z:2},'minecraft:barrel');
  for(const [slot,item,count] of [[0,'iron_hoe',1],[1,'wheat_seeds',8]]) {
   await f.r.run(`item replace block 3 78 2 container.${slot} with ${item} ${count}`);
   result(await f.c.act('mc.take',f.body,{x:3,y:78,z:2,item:`minecraft:${item}`,count}),'done','taken');
  }
  const soil={x:4,y:77,z:0},plant={x:4,y:78,z:0};
  await setBlock(f,soil,'minecraft:dirt');
  // The doorway-sized golem's native eye is lower than the old full-size mob's.
  // From spawn the ray to the soil centre intersects the intervening floor:
  // being within four blocks is not sufficient. Keep that refusal, then approach
  // using ordinary navigation before exercising the protection callback writer.
  result(await f.c.act('mc.till_sow',f.body,{...soil,seed:'minecraft:wheat_seeds'}),'rejected','out_of_reach');
  await blockViews(f,soil,'minecraft:dirt');await blockViews(f,plant,'minecraft:air');
  result(await f.c.act('mc.goto',f.body,{x:4,y:78,z:0,r:1}),'done','arrived');
  await f.r.run('cmprotect survival-till-deny');
  result(await f.c.act('mc.till_sow',f.body,{...soil,seed:'minecraft:wheat_seeds'}),'rejected','protected');
  await blockViews(f,soil,'minecraft:dirt');await blockViews(f,plant,'minecraft:air');
  await f.r.run('cmprotect survival-place-plant-obstruct');
  result(await f.c.act('mc.till_sow',f.body,{...soil,seed:'minecraft:wheat_seeds'}),'failed','interrupted');
  assert.match(await f.r.run('cmprotect status'),/survival:place:plant-obstruct/);
  await blockViews(f,soil,'minecraft:dirt');await blockViews(f,plant,'minecraft:stone');
  await setBlock(f,plant,'minecraft:air');
  result(await f.c.act('mc.till_sow',f.body,{...soil,seed:'minecraft:wheat_seeds'}),'done','sown');
  await blockViews(f,soil,'minecraft:farmland');await blockViews(f,plant,'minecraft:wheat');
  result(await f.c.act('mc.harvest',f.body,{crop:'wheat',count:1}),'rejected','none_found');
  await f.r.run('setblock 4 78 0 wheat[age=7]');
  await until(()=>f.o.blockAt(4,78,0)==='wheat');
  await f.r.run('cmprotect survival-break-deny');
  result(await f.c.act('mc.harvest',f.body,{crop:'wheat',count:1}),'rejected','protected');
  assert.match(await f.r.run('execute if block 4 78 0 wheat[age=7]'),/Test passed/);
  const e=result(await f.c.act('mc.harvest',f.body,{crop:'wheat',count:1}),'done','harvested');
  assert.deepEqual(e,{changed:1,replanted:1});
  assert.match(await f.r.run('execute if block 4 78 0 wheat[age=0]'),/Test passed/);
  await blockViews(f,plant,'minecraft:wheat');
  assert.match(await f.r.run('data get entity '+f.e.uuid+' equipment.mainhand.components'),/damage/);
  result(await f.c.act('mc.till_sow',f.body,{x:8,y:77,z:0,seed:'minecraft:wheat_seeds'}),'rejected','not_in_claim');
  assert.match(await f.r.run('execute if block 8 77 0 stone'),/Test passed/);
  assert.deepEqual(f.c.violations,[]);
 });
 await t.test('bounded outing actually moves and failed search never asserts found',async t=>{
  const f=await fixture(t),before=await serverPos(f);
  const e=result(await f.c.act('mc.explore',f.body,args['mc.explore'],{deadline_s:5}),'done','explored');
  assert.equal(e.found,false);const after=await serverPos(f);
  assert.ok(Math.hypot(after.x-before.x,after.z-before.z)>.1);
  await until(()=>Math.hypot(f.o.entityByUuid(f.e.uuid).position.x-after.x,f.o.entityByUuid(f.e.uuid).position.z-after.z)<.2);
  result(await f.c.act('mc.explore',f.body,{dir:'west',seconds:1,block:'minecraft:diamond_ore'},{deadline_s:5}),'failed','none_found');
  assert.match(await f.r.run('execute if block 0 77 0 stone'),/Test passed/);
  assert.deepEqual(f.c.violations,[]);
 });
});
