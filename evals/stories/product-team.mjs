// Product walking+flying hut lifecycle and real paired timing. No reducer drive
// callback, synthetic result, live inference or adapter moderation modification.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {productFixture} from './product-fixture.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep,command} from '../../driver/conformance/fixture.mjs';
import {blockViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {withTeamHost} from './product-team-control.mjs';
import {productTeamExpectations,productTeamViews} from './product-team-contract.mjs';
const params={source:{x:-6,y:78,z:6},shape:'hut',origin:{x:0,y:78,z:0},size:{width:5,depth:5,height:3},block:'minecraft:oak_planks'};
const claim={min:{x:-8,y:0,z:-8},max:{x:7,y:100,z:7}},key=p=>`${p.x},${p.y},${p.z}`;
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
// Independently specified closed hut mask: floor+roof and perimeter middle.
const cells=[];for(let x=0;x<5;x++)for(let y=78;y<=80;y++)for(let z=0;z<5;z++)if(y===78||y===80||x===0||x===4||z===0||z===4)cells.push({x,y,z});
assert.equal(cells.length,66);
async function trial({dataClass,team,restock=false,signal}){
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-team-')),trace=path.join(dir,'wire.jsonl');
 const previous=process.env.CRAFTMAX_KIT_TRACE;process.env.CRAFTMAX_KIT_TRACE=trace;
 const rotation=rotateStoryWireTrace(trace);let passed=false;
 try{
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]');
  await f.r.run('tp Owner -6 78 -6');
  await f.r.run('setblock -6 78 6 chest');
  if(!restock)await f.r.run('data merge block -6 78 6 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:64},{Slot:1b,id:"minecraft:oak_planks",count:2}]}');
  const helpers=[{body:f.body,claim,reach:4}],identities=[{body:f.body,data:f.data}];
  if(team){
   await command(f.o,'/helper spawn-team Dot golem','spawned');
   const p=(await f.c.next(m=>m.method==='body.appeared'&&m.params.body!==f.body)).params;
   assert.equal(p.data.owner.player,f.data.owner.player);assert.equal(p.data.owner.data_class,dataClass);assert.equal(p.data.capabilities.moves,'walk');
   helpers.unshift({body:p.body,claim,reach:4});identities.push({body:p.body,data:p.data});
  }
  for(const h of identities){const p=h.data.capabilities.moves==='walk'?{x:-4,y:78,z:-4}:{x:-4,y:82,z:-4};
   const r=await f.c.act('mc.goto',h.body,{...p,r:1},{deadline_s:15});assert.equal(r.result.status,'done');}
  await sleep(600);
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -7 78 -4');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  const audit=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(audit).length;
  const traceStart=readStoryWireTrace(trace).length;
  const host=await f.session.createTeamHost({params,helpers});
  const start=performance.now();
  await withTeamHost(host,signal,async()=>{
  const work=host.start();
  // Attach immediately: any physical/host failure is observed while waiting for
  // the advisory, never an unhandled rejection or a false restock timeout.
  let failure;work.catch(error=>{failure=error;});
  if(restock){
   await until(()=>{signal.throwIfAborted();if(failure)throw failure;host.snapshot();return messages.some(s=>s.endsWith('Shared build is waiting for materials. Restock the source chest; the helpers will continue.'));},30000);
   assert.ok(host.snapshot().regions.some(r=>r.status!=='done'));
   await f.r.run('data merge block -6 78 6 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:64},{Slot:1b,id:"minecraft:oak_planks",count:2}]}');
  }
  await work;signal.throwIfAborted();assert.equal(host.snapshot().status,'done');
  });
  const wallMs=performance.now()-start;await sleep(1000);
  const texts=messages.filter(s=>identities.some(h=>s.startsWith(`${h.data.name}: `))).map(s=>s.slice(s.indexOf(': ')+2));
  assert.deepEqual(texts,[...(restock?['Shared build is waiting for materials. Restock the source chest; the helpers will continue.']:[]),'Shared build complete: 66 / 66 cells verified.']);
  assert.deepEqual(foreign.filter(s=>identities.some(h=>s.startsWith(`${h.data.name}: `))),[]);
  const expected=new Set(cells.map(key));
  for(let x=-1;x<=5;x++)for(let y=77;y<=81;y++)for(let z=-1;z<=5;z++)await blockViews(f,{x,y,z},y===77?'minecraft:stone':expected.has(key({x,y,z}))?params.block:'minecraft:air');
  await f.r.run('tp Owner -6 78 5');await until(()=>f.o.blockAt(-6,78,6)==='chest');await ownerChest(f,params.source,[]);
  for(let slot=0;slot<27;slot++)assert.match(await f.r.run(`data get block -6 78 6 Items[{Slot:${slot}b}]`),/Found no elements|No elements/);
  for(const h of identities){const r=await f.c.act('mc.query',h.body,{what:'inventory'});assert.deepEqual(r.result.evidence.inventory,[]);}
  assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]'),/Test failed/);
  const all=readStoryWireTrace(trace).slice(traceStart),sent=all.filter(r=>r.direction==='out'&&identities.some(h=>h.body===r.message.params?.body)),records=rows(audit).slice(baseline);
  const placed=sent.filter(r=>r.message.method==='mc.place');assert.equal(placed.length,66);assert.deepEqual(new Set(placed.map(r=>key(r.message.params.args))),expected);
  const placementsByRole=Object.fromEntries(['walk','fly'].map(role=>[role,placed.filter(r=>identities.find(h=>h.body===r.message.params.body)?.data.capabilities.moves===role).length]));
  assert.ok(placementsByRole.fly>0,'flying helper must actually place');
  if(team)assert.ok(placementsByRole.walk>0,'walking helper must actually place, queries do not qualify');
  for(const row of sent){const receipts=all.filter(r=>r.direction==='in'&&r.message.id===row.message.id&&r.message.result),matches=records.filter(r=>r.id===row.message.id);
   assert.equal(receipts.length,1);assert.equal(matches.length,1);assert.deepEqual(matches[0].result,receipts[0].message.result);assert.equal(matches[0].result.status,'done','zero mutual or other rejections');
   if(row.message.method==='mc.reply'){assert.equal(matches[0].result.code,'shown');assert.equal(matches[0].result.evidence.shown,row.message.params.args.text);}
  }
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  passed=true;return {team,restock,wallMs,placements:66,placementsByRole,actions:sent.length,walkActions:sent.filter(r=>identities.find(h=>h.body===r.message.params.body)?.data.capabilities.moves==='walk').length,
   rejections:0,private:true,worldExact:true,conserved:66};
 }finally{
  const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  rotation.close();if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
  if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`private team trace retained: ${trace}`);
  if(errors.length)throw new AggregateError(errors,'team cleanup failed');
 }
}
export async function collectProductTeam({dataClass='minor',signal=AbortSignal.timeout(900000)}={}){
 const pairs=[];for(let round=0;round<3;round++){
  const pair={};for(const mode of round%2?['team','solo']:['solo','team'])pair[mode]=await trial({dataClass,team:mode==='team',signal});
  pairs.push(pair);assert.ok(pair.team.wallMs<pair.solo.wallMs,JSON.stringify({round,pair}));
 }
 const restock=await trial({dataClass,team:true,restock:true,signal});
 return {scope:'product full hut, three paired timing trials plus real restock',dataClass,pairs,restock};
}
export function productTeamSession(story,{dataClass='minor'}={}){
 productTeamExpectations(story.id);let preparation,closed=false;
 return {async collect(step,{signal}){
  if(closed)throw Error('team story closed');preparation??=collectProductTeam({dataClass,signal}).then(productTeamViews);
  return (await preparation)[step.view];
 },async close(){closed=true;try{await preparation;}catch{}}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductTeam({dataClass:process.argv[2]??'minor'})));}catch(error){console.error(error.stack);process.exitCode=1;}
}
