// Real single-endpoint product basement diagnostic, NOT GOL01 readiness: the
// walkthrough's endpoint handoff still needs the generation-bound mesh host.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {productFixture} from './product-fixture.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
const xyz=p=>`${p.x} ${p.y} ${p.z}`;
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
export async function collectProductBasement({dataClass='minor',signal=AbortSignal.timeout(600000)}={}){
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-basement-')),trace=path.join(dir,'wire.jsonl');
 const previous=process.env.CRAFTMAX_KIT_TRACE;process.env.CRAFTMAX_KIT_TRACE=trace;
 const rotation=rotateStoryWireTrace(trace);let passed=false;
 try{
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass,kind:'golem'});
  await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]');
  const params={origin:{x:0,y:78,z:0},staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}};
  await f.r.run('fill -6 73 -3 7 77 3 dirt');for(const p of [params.staging,params.drops_to])await f.r.run(`setblock ${xyz(p)} chest`);
  await f.r.run('tp Owner -6 78 -6');
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness 10 78 -6');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  assert.match(await f.r.run('clone -8 73 -8 7 85 7 -8 110 -8 replace force'),/cloned/);
  const cells=[];for(let x=-5;x<=-1;x++)for(let y=74;y<=76;y++)for(let z=-2;z<=2;z++)cells.push({x,y,z});
  for(let x=0;x<=7;x++)for(let y=74+Math.floor(x/2);y<=77;y++)for(let z=-1;z<=1;z++)cells.push({x,y,z});
  for(let z=-1;z<=1;z++)cells.push({x:-1,y:77,z});assert.equal(cells.length,138);
  for(const p of cells)await f.r.run(`setblock ${p.x} ${p.y+37} ${p.z} air`);
  const expected=[{slot:0,item:'minecraft:dirt',count:64},{slot:1,item:'minecraft:dirt',count:64},{slot:2,item:'minecraft:dirt',count:10}];
  await f.r.run(`data merge block 1 115 5 {Items:[${expected.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
  const audit=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(audit).length;
  let calls=0,statusCount=null;
  const recorded=createModelPort({backend:recordedBackend({directory:new URL('../recordings/basement-owner/',import.meta.url)})});
  const host=await f.session.createBasementHost(f.body,{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},params,
   port:{async dispatch(a){calls++;const e=await recorded.dispatch(a);assert.ok(e.payload.reply,JSON.stringify(e.payload.error));return e;}},
   observeTransition:(event,before)=>{if(event.kind==='owner.instruction'&&event.payload.line==='Pip, status')statusCount={cleared:before.core.job.cleared,moved:before.core.haul?.job?.moved??0};}});
  witness.bot.chat('Pip, dig out a 5 x 5 basement under the house.');await sleep(500);assert.equal(calls,0);
  f.o.bot.chat('Pip, dig out a 5 x 5 basement under the house.');
  await until(()=>{signal.throwIfAborted();return host.snapshot().core.job?.cleared>=10;},120000);
  f.o.bot.chat('Pip, status');
  await until(()=>{signal.throwIfAborted();return host.snapshot().status==='idle-follow';},480000);
  await host.flush();await sleep(1000);signal.throwIfAborted();
  const m=host.snapshot();assert.equal(calls,1);assert.equal(m.core.job.cleared,138);assert.equal(m.core.haul.job.moved,138);assert.ok(statusCount);
  const feedback=['I will dig the checked basement and haul its dirt.',`Basement blocks cleared: ${statusCount.cleared}/138; dirt delivered: ${statusCount.moved}/138.`,
   'The basement is dug and its dirt delivered. I am returning to you.'];
  assert.deepEqual(messages.filter(s=>s.startsWith(`${f.data.name}: `)),feedback.map(s=>`${f.data.name}: ${s}`));
  assert.deepEqual(foreign.filter(s=>s.startsWith(`${f.data.name}: `)),[]);
  assert.match(await f.r.run('execute if blocks -8 73 -8 7 85 7 -8 110 -8 all'),/Test passed/);
  for(const p of cells)await until(()=>f.o.blockAt(p.x,p.y,p.z)==='air');
  await until(()=>f.o.blockAt(1,78,5)==='chest');await ownerChest(f,params.drops_to,expected);await ownerChest(f,params.staging,[]);
  for(const [p,items] of [[params.drops_to,expected],[params.staging,[]]])for(let slot=0;slot<27;slot++){
   const value=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`),want=items.find(s=>s.slot===slot);
   if(want){assert.ok(value.includes(`id: "${want.item}"`),value);assert.match(value,new RegExp(`count: ${want.count}(?:[, }]|$)`));}
   else assert.match(value,/Found no elements|No elements/);
  }
  const inventory=await f.c.act('mc.query',f.body,{what:'inventory'});assert.deepEqual(inventory.result.evidence.inventory,[]);
  assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]'),/Test failed/);
  const all=readStoryWireTrace(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),records=rows(audit).slice(baseline);
  const text=sent.filter(r=>r.message.method==='mc.reply');assert.deepEqual(text.map(r=>r.message.params.args.text),feedback);
  for(const row of sent){const receipts=all.filter(r=>r.direction==='in'&&r.message.id===row.message.id&&r.message.result),matches=records.filter(r=>r.id===row.message.id);
   assert.equal(receipts.length,1);assert.equal(matches.length,1);assert.deepEqual(matches[0].result,receipts[0].message.result);assert.equal(matches[0].result.status,'done');
   if(row.message.method==='mc.reply'){assert.equal(matches[0].result.code,'shown');assert.equal(matches[0].result.evidence.shown,row.message.params.args.text);}
  }
  assert.equal(sent.filter(r=>r.message.method==='mc.dig').length,138);assert.deepEqual(f.c.violations,[]);
  passed=true;return {scope:'single-endpoint walking product basement; NOT mesh/GOL01 qualification',dataClass,modelCalls:calls,cleared:138,delivered:138,
   feedback,wireActions:sent.length,private:true,exactWorld:true,emptyInventory:true,noDrops:true};
 }finally{
  const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
  rotation.close();if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`private diagnostic trace retained: ${trace}`);if(errors.length)throw new AggregateError(errors,'basement cleanup failed');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductBasement({dataClass:process.argv[2]??'minor'})));}
 catch(error){console.error(error.stack);process.exitCode=1;}
}
