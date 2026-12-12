// Real click packets -> pure menu controller -> existing build -> three views.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {joinOwner} from '../../driver/src/owner.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {menuPositivePages,menuPositiveCompletion,gradeMenuPositive} from './menu-positive-contract.mjs';
import {productFixture} from './product-fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {initialMenuMemory,menuStep,requiredActs} from '../../minds/menu/index.js';
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
import {StoryCapture,capturePath} from '../replay/story-capture.mjs';
const source={x:-6,y:78,z:7},destination={x:6,y:78,z:7};
export async function closeMenuResources(cleanup){
 const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
 if(errors.length)throw new AggregateError(errors,'menu cleanup failed');
}
export function menuSession(story, {dataClass='minor',replayPath} = {}) {
 if(replayPath !== undefined)replayPath=capturePath(replayPath);
 const cleanup=[];let preparation,closed=false,capture;
 const run=async signal=>{
  const check=()=>{signal.throwIfAborted();if(closed)throw new Error('menu fixture closed');};
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-menu-')),wire=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  process.env.CRAFTMAX_KIT_TRACE=wire;const rotation=rotateStoryWireTrace(wire);
  cleanup.push(()=>{rotation.close();if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});check();
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'MenuWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative MenuWitness');await f.r.run('tp MenuWitness -3 78 0');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  await f.r.run(`setblock -6 78 7 chest`);
  await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:9}]}');
  await blockViews(f,source,'minecraft:chest');
  const config={owner:f.data.owner.player,acts:f.data.capabilities.ops,source,destination,
   claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}}};
  const host=await f.session.createMenuHost(f.body,{source,destination,claim:config.claim,
   observeTransition:replayPath?((event,before,out)=>{
    capture??=new StoryCapture(replayPath,{body:f.body,initialMemory:before,mind:'helper-menu'});
    assert.deepEqual(capture.advance(event),out,'captured product menu transition diverged');
   }):undefined});
  let memory,clicks=0,menus=0,modelRequests=0;
  const trace=[];
  const incoming=async wire=>{check();trace.push({direction:'in',event:wire});memory=await host.flush();};
  await f.o.bot.activateEntity(f.o.entityByUuid(f.e.uuid));clicks++;
  await incoming(await f.c.next(m=>m.method==='mc.clicked'));menus++;
  async function choose(key,{look=false}={}) {
   const page=memory.page;assert.ok(page?.armed);
   const expected=menuPositivePages[menus-1];assert.ok(expected,'unexpected GUI page');
   assert.deepEqual(page.items.map(i=>[i.job,i.label]),expected.items);
   const item=page.items.find(i=>i.job===`menu.${key}`);assert.ok(item,key);
   const label=i=>typeof i?.customName==='string'?i.customName:i?.customName?.value;
   const w=await until(()=>{
    const window=f.o.bot.currentWindow;
    return window&&page.items.every(i=>window.slots[i.slot]?.name===i.icon.slice(10)&&label(window.slots[i.slot])===i.label)&&label(window.slots[26])==='Stop'&&window;
   });
   assert.ok(JSON.stringify(w.title).includes(expected.title),'independent visible GUI title');
   assert.equal(label(w.slots[item.slot]),expected.items.find(([job])=>job===item.job)[1]);
   assert.equal(label(w.slots[26]),'Stop');
   if(look){
    const Vec=f.o.bot.entity.position.constructor;
    // lookAt(force) updates local angles before the next physics packet. Fence
    // the outgoing move event, not a fixed sleep, before sending the GUI click.
    const sent=once(f.o.bot,'move',{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
    await f.o.bot.lookAt(new Vec(0.5,77.9,2.5),true);await sent;
   }
   await f.o.bot.clickWindow(item.slot,0,0);clicks++;
   const chosen=await f.c.next(m=>m.method==='menu.chosen');
   await incoming(chosen);if(memory.page)menus++;
   if(key==='build')assert.ok(memory.draft,`build ray refused: ${JSON.stringify(chosen.params.data.looking_at)}; owner=${JSON.stringify(chosen.params.data.owner_pos)}`);
  }
  // Looking while the menu is open uses the server's current ray, never an invented target.
  await choose('build',{look:true});await choose('floor');await choose('small');await choose('oak');
  assert.equal(memory.core.job?.status,'done',JSON.stringify(memory.core.job));
  assert.equal(memory.core.job.placed,9);
  const origin={x:0,y:78,z:2};
  for(let x=-1;x<=3;x++)for(let z=-1;z<=3;z++)await blockViews(f,{x:origin.x+x,y:78,z:origin.z+z},x>=0&&x<3&&z>=0&&z<3?'minecraft:oak_planks':'minecraft:air');
  await handViews(f,null);
  const stock=await f.r.run('data get block -6 78 7 Items');assert.match(stock,/\[\]/);
  // Independent owner inventory packets, not the reducer's predicted source total.
  const Vec=f.o.bot.entity.position.constructor;
  await Promise.all([once(f.o.bot,'forcedMove',{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])}),f.r.run('tp Owner -6 78 5')]);
  const win=await f.o.bot.openContainer(f.o.bot.blockAt(new Vec(-6,78,7)));
  assert.deepEqual(win.containerItems(),[]);await win.close();
  assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
  await until(()=>{check();return messages.includes(`${f.data.name}: ${menuPositiveCompletion}`);},10000);await sleep(500);check();
  const frames=readStoryWireTrace(wire),sent=frames.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
  const pages=sent.filter(r=>r.message.method==='menu.open').map(r=>r.message.params.args);
  gradeMenuPositive(pages,{limit:f.c.hello.limits.reply_chars[dataClass]});
  const replies=sent.filter(r=>r.message.method==='mc.reply');assert.equal(replies.length,1);assert.equal(replies[0].message.params.args.text,menuPositiveCompletion);
  assert.deepEqual(messages.filter(s=>s.startsWith(`${f.data.name}: `)),[`${f.data.name}: ${menuPositiveCompletion}`]);
  assert.deepEqual(foreign.filter(s=>s.startsWith(`${f.data.name}: `)),[]);assert.equal(witness.bot.currentWindow,null);
  for(const s of sent){
   const receipts=frames.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),records=audit.filter(r=>r.id===s.message.id);
   assert.equal(receipts.length,1);assert.equal(records.length,1);assert.deepEqual(receipts[0].message.result,records[0].result);assert.equal(records[0].result.status,'done');
   if(s.message.method==='mc.reply'){assert.equal(records[0].result.code,'shown');assert.equal(records[0].result.evidence.shown,menuPositiveCompletion);}
   if(s.message.method==='menu.open')assert.equal(records[0].result.code,'menu_opened');
  }
  assert.ok(menuPositiveCompletion.length<=f.c.hello.limits.reply_chars[dataClass]);
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  // Each omitted required act independently removes the job from the actual reducer output.
  let hiddenChecks=0;
  for(const [kind,acts] of Object.entries(requiredActs))for(const act of acts){
   const limited=initialMenuMemory(f.body,{...config,acts:config.acts.filter(a=>a!==act)});
   const out=menuStep({kind:'mc.clicked',body:f.body,seq:1,payload:{player:config.owner}},limited);
   assert.ok(!out.actions[0].payload.items.some(i=>i.job===`menu.${kind}`));hiddenChecks++;
  }
  await mkdir(new URL('../out/',import.meta.url),{recursive:true});
  await writeFile(new URL('../out/menu-wire.jsonl',import.meta.url),trace.map(r=>JSON.stringify(r)).join('\n')+'\n');
  return {wire:{clicks,menus,modelRequests,placed:9,violations:0,hiddenChecks},
   owner:{exactCells:9,labelsReviewed:true,sourceEmpty:true,handEmpty:true},
   server:{exactCells:9,sourceEmpty:true,noDrops:true}};
 };
 return {async collect(step,{signal}){if(!preparation)preparation=run(signal);return (await preparation)[step.view];},
  replay(){return capture?.info();},
  async close(){closed=true;try{await preparation;}catch{}
   const errors=[];try{capture?.finish();}catch(e){errors.push(e);}
   try{await closeMenuResources(cleanup);}catch(e){errors.push(e);}
   if(errors.length)throw new AggregateError(errors,'menu finalization failed');}};
}
