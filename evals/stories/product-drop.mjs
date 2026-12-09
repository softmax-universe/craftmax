// A labelled transport injection, followed by REAL physical product completion.
// No server rule/moderator changes. Restart reconstructs the same semantic text
// through a fresh private producer; the owner's durable gate must refuse resend.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {productDropExpectations,productDropViews} from './product-drop-contract.mjs';
import {productFixture} from './product-fixture.mjs';
import {injectedTextDrop} from './injected-text-drop.mjs';
import {withTeamHost} from './product-team-control.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
const shortage='Build needs 4 minecraft:oak_planks. Restock the source chest; I will continue.';
const completion='Build complete: 4 / 4 cells verified.';
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
export async function collectProductDrop({dataClass='minor',signal=AbortSignal.timeout(180000)}={}){
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-drop-')),trace=path.join(dir,'wire.jsonl');
 const old=Object.fromEntries(['HOME','CRAFTMAX_PROXY_URL','CRAFTMAX_KIT_TRACE'].map(k=>[k,process.env[k]]));
 let passed=false;
 try{
  // Isolated disposable OS-home custody root: no shared owner ledger poisoning.
  const ep=endpointConfig(),proxy=await injectedTextDrop({url:ep.url,tls:ep.tls,text:shortage});cleanup.push(()=>proxy.close());
  process.env.HOME=dir;process.env.CRAFTMAX_PROXY_URL=proxy.url;process.env.CRAFTMAX_KIT_TRACE=trace;
  const rotation=rotateStoryWireTrace(trace);cleanup.push(()=>rotation.close());
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass}),messages=[];
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -3 78 -3');
  const foreign=[];witness.bot.on('messagestr',s=>foreign.push(s));
  f.o.bot.on('messagestr',s=>messages.push(s));await f.r.run('tp Owner -6 78 -6');
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const reports=[];
  for(const phase of ['injected-drop','fresh-session-no-resend']){
   signal.throwIfAborted();
   if(phase==='fresh-session-no-resend'){
    f.session.close();await sleep(200);f.session=await new AgentSession().connect();const s=f.session;cleanup.push(()=>s.close());
    await until(()=>s.helpers.has(f.body));
   }
   const session=f.session,start=messages.length;
   await f.r.run('fill 0 78 0 1 78 1 air');await f.r.run('setblock -6 78 7 chest');
   await f.r.run('data merge block -6 78 7 {Items:[]}');
   const host=await session.createMindHost(f.body,{claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},reach:4});
   await withTeamHost({close(){host.close();if(signal.aborted)session.close();}},signal,async()=>{
   const pending=host.start({kind:'build',params:{source:{x:-6,y:78,z:7},shape:'floor',origin:{x:0,y:78,z:0},size:{width:2,depth:2},block:'minecraft:oak_planks'}});
   // Failure is retained even if a pre-restock assertion exits; close wakes host.
   pending.catch(()=>{});cleanup.push(async()=>{host.close();session.close();await pending.catch(()=>{});});
   await until(()=>{signal.throwIfAborted();return host.diagnostics().job?.status==='waiting-material';},30000);
   if(phase==='injected-drop')await until(()=>proxy.events.some(e=>e.kind==='injected-not-server'),10000);
   // Allow several genuine source polls with the missing stock unchanged.
   await sleep(1500);assert.deepEqual(messages.slice(start).filter(s=>s.startsWith(`${f.data.name}: `)),[]);
   await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:4}]}');
   const result=await pending;assert.equal(result.status,'done',JSON.stringify(result));
   await until(()=>messages.slice(start).includes(`${f.data.name}: ${completion}`));
   signal.throwIfAborted();
   });
   await sleep(500);
   assert.deepEqual(messages.slice(start).filter(s=>s.startsWith(`${f.data.name}: `)),[`${f.data.name}: ${completion}`]);
   const view={...f,c:{act:(op,body,args)=>session.request(op,body,args)}};
   for(let x=-1;x<=2;x++)for(let z=-1;z<=2;z++)await blockViews(view,{x,y:78,z},x>=0&&x<2&&z>=0&&z<2?'minecraft:oak_planks':'minecraft:air');
   await handViews(view,null);await ownerChest(view,{x:-6,y:78,z:7},[]);
   assert.deepEqual((await session.request('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
   assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
   assert.deepEqual(session.connector.violations,[]);reports.push({phase,cells:4,completionLines:1,shortageLines:0});
  }
  const events=proxy.events;assert.equal(events.filter(e=>e.kind==='injected-not-server').length,1);
  assert.equal(events.filter(e=>e.kind==='forwarded'&&e.text===shortage).length,0,'durable ban must prevent reconstructed shortage crossing socket');
  assert.deepEqual(events.filter(e=>e.kind==='forwarded').map(e=>e.text),[completion,completion]);
  assert.deepEqual(foreign.filter(s=>s.startsWith(`${f.data.name}: `)),[],'completion is owner-private');
  assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  const all=readStoryWireTrace(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
  const injected=events.find(e=>e.kind==='injected-not-server');
  assert.equal(sent.filter(r=>r.message.method==='mc.reply'&&r.message.params.args.text===shortage).length,1);
  assert.equal(audit.filter(r=>r.id===injected.id).length,0,'injected drop is NOT a server action/moderation count');
  for(const r of sent.filter(r=>r.message.id!==injected.id)){
   const records=audit.filter(a=>a.id===r.message.id),receipts=all.filter(a=>a.direction==='in'&&a.message.id===r.message.id&&a.message.result);
   assert.equal(records.length,1);assert.equal(receipts.length,1);assert.deepEqual(records[0].result,receipts[0].message.result);assert.equal(records[0].result.status,'done');
   if(r.message.method==='mc.reply'){
    assert.equal(records[0].result.code,'shown');assert.equal(records[0].result.evidence.shown,completion);
   }
  }
  assert.equal(sent.filter(r=>r.message.method==='mc.place').length,8);
  passed=true;return {scope:'labelled injected transport drop; NOT actual moderator counts',dataClass,injectedDrops:1,actualModeratorDrops:0,
   durableNoResend:true,freshSessions:2,physicalCells:8,privateShownCompletions:2,reports,
   shortageSends:sent.filter(r=>r.message.method==='mc.reply'&&r.message.params.args.text===shortage).length,
   private:true,auditMatches:true,injectedAbsent:true,worldExact:true,conserved:8,noDrops:true};
 }finally{
  const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;
  if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`private injected-drop trace retained: ${trace}`);
  if(errors.length)throw new AggregateError(errors,'drop cleanup failed');
 }
}
export function productDropSession(story,{dataClass='minor'}={}){
 productDropExpectations(story.id);let preparation,closed=false;
 return {async collect(step,{signal}){
  if(closed)throw Error('drop story closed');
  preparation??=collectProductDrop({dataClass,signal});
  return productDropViews(await preparation)[step.view];
 },async close(){closed=true;try{await preparation;}catch{}}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductDrop({dataClass:process.argv[2]??'minor'})));}catch(error){console.error(error.stack);process.exitCode=1;}
}
