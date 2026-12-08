// Owned Paper: real chat/ray -> product host -> owner ledger -> actual receipts.
import assert from 'node:assert/strict';
import {ownerWallCapture} from '../replay/owner-wall-capture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {ownerRepliesCapture} from '../replay/owner-replies-capture.mjs';
import {OwnerStorageTimeline} from '../../driver/src/owner-storage-transition.mjs';
import {ownerJobStories} from './product-owner-jobs-contract.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
export function productOwnerJobsSession(story,{dataClass='minor',replayPath}={}){
 if(replayPath!==undefined&&!['US-OWN-11','US-OWN-22'].includes(story.id))throw Error('owner jobs capture unsupported');
 const capture=story.id==='US-OWN-22'?ownerRepliesCapture(replayPath,'product-owner-storage'):ownerWallCapture(replayPath);
 const cleanup=[];let preparation,closed=false,activeHost;
 const run=async signal=>{
  const p=ownerJobStories[story.id];assert(p);signal.throwIfAborted();
  const dir=fs.mkdtempSync(path.join(tmpdir(),'owner-jobs-story-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});let session=f.session;
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -2 78 -2');
  const messages=[],foreign=[];f.o.bot.on('messagestr',line=>messages.push(line));witness.bot.on('messagestr',line=>foreign.push(line));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const baseline=rows(auditFile).length,source={x:-3,y:78,z:0},destination={x:3,y:78,z:0};
  await f.r.run('setblock -3 78 0 chest');await f.r.run('setblock 3 78 0 chest');
  const count=p.mode==='wall'?4:3;
  await f.r.run(`data merge block -3 78 0 {Items:[{Slot:0b,id:"minecraft:stone",count:${count}}]}`);
  const options={...(p.mode==='storage'?{storageTimeline:new OwnerStorageTimeline(f.body,capture.observeTransition)}:{observeTransition:capture.observeTransition}),mode:p.mode,claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},allowed_blocks:['minecraft:stone']};
  let host=await session.createOwnerJobsHost(f.body,options),restarts=0;
  activeHost=host;if(closed){host.close();throw Error('owner jobs story closed');}
  if(p.mode==='wall'){
   f.o.bot.chat('Pip, build a wall');await until(()=>messages.includes(`${f.data.name}: ${p.lines[0]}`));
   await sleep(500);
   const before=rows(trace).filter(r=>r.direction==='out'&&r.message.params?.body===f.body&&r.message.method!=='mc.reply');
   assert.deepEqual(before,[],'vague wall instruction sent work before an answer');
   assert.equal(host.snapshot().questions,1);assert.equal(host.snapshot().jobs,0);
   f.o.bot.chat('Pip, source (-3,78,0), wall at (0,78,3), width 2 height 2 minecraft:stone');
  }else{
   const V=f.o.bot.entity.position.constructor;
   await f.r.run('tp Owner 0 78 -2');await sleep(300);
   await f.o.bot.lookAt(new V(3.5,78.5,.5));await sleep(300);
   f.o.bot.chat("Pip, that's my storage chest");await until(()=>messages.includes(`${f.data.name}: ${p.lines[0]}`));await host.flush();
   // New authenticated session, no copied host state or injected alias input.
   session.close();await session.connector.whenClosed();
   session=await new AgentSession().connect();cleanup.push(()=>session.close());
   const appeared=await session.events({op:'body.appeared',wait_s:10});assert.ok(appeared.events.some(e=>e.params.body===f.body));
   await session.events({op:'mc.state',wait_s:10});
   host=await session.createOwnerJobsHost(f.body,options);restarts++;
   activeHost=host;if(closed){host.close();throw Error('owner jobs story closed');}
   await f.o.bot.lookAt(new V(-2.5,78.5,.5));await sleep(300);
   f.o.bot.chat('Pip, put it in storage');
  }
  try{await until(()=>{host.snapshot();return messages.includes(`${f.data.name}: ${p.lines[1]}`);},60000);}
  catch(error){const events=await session.events({cursor:0});throw Error(`${error.message}: ${JSON.stringify({state:host.snapshot(),heard:events.events.filter(e=>e.method==='mc.heard').map(e=>e.params.data),lines:messages.filter(l=>l.startsWith(f.data.name)),sent:rows(trace).filter(r=>r.direction==='out').map(r=>r.message.method)})}`);}
  await host.flush();await sleep(500);signal.throwIfAborted();assert.equal(host.snapshot().status,'done');
  const helperLines=messages.filter(l=>l.startsWith(`${f.data.name}: `)&&!l.endsWith('resting while disconnected.'));
  assert.deepEqual(helperLines,p.lines.map(l=>`${f.data.name}: ${l}`));
  assert.deepEqual(foreign.filter(l=>l.startsWith(`${f.data.name}: `)),[]);
  await handViews(f,null);await ownerChest(f,source,[]);
  await ownerChest(f,destination,p.mode==='storage'?[{slot:0,item:'minecraft:stone',count:3}]:[]);
  for(let x=-4;x<=4;x++)for(let y=77;y<=80;y++)for(let z=-1;z<=4;z++){
   const expected=y===77?'minecraft:stone':y===78&&z===0&&(x===-3||x===3)?'minecraft:chest'
    :p.mode==='wall'&&z===3&&x>=0&&x<=1&&y>=78&&y<=79?'minecraft:stone':'minecraft:air';
   await blockViews(f,{x,y,z},expected);
  }
  const sourceNBT=await f.r.run('data get block -3 78 0 Items');assert.match(sourceNBT,/\[\]/);
  if(p.mode==='storage')assert.match(await f.r.run('execute if data block 3 78 0 Items[{Slot:0b,id:"minecraft:stone",count:3}]'),/Test passed/);
  const noDrops=await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]');assert.match(noDrops,/Test failed/);
  const all=rows(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
  const result=s=>{const matched=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result);assert.equal(matched.length,1);return matched[0].message.result;};
  assert.equal(new Set(sent.map(s=>s.message.id)).size,sent.length);
  for(const s of sent){const record=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(record.length,1);assert.deepEqual(record[0].result,result(s));assert.equal(result(s).status,'done');}
  const text=sent.filter(s=>s.message.method==='mc.reply');assert.deepEqual(text.map(s=>s.message.params.args.text),p.lines);
  for(const s of text){assert.equal(result(s).code,'shown');assert.equal(result(s).evidence.shown,s.message.params.args.text);}
  const places=sent.filter(s=>s.message.method==='mc.place'),stores=sent.filter(s=>s.message.method==='mc.store');
  assert.equal(places.length,p.placed);const stored=stores.reduce((n,s)=>n+(result(s).evidence.count??0),0);assert.equal(stored,p.stored);
  assert.deepEqual(session.connector.violations,[]);assert.equal(session.fault,null);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  return {wire:{product:true,questions:text.filter(s=>s.message.params.args.text===p.lines[0]&&p.mode==='wall').length,shown:text.length,placed:places.length,stored,restarts,violations:session.connector.violations.length},
   owner:{exactFeedback:helperLines.length===p.lines.length,private:foreign.filter(l=>l.startsWith(`${f.data.name}: `)).length===0,worldExact:true,handEmpty:true},
   server:{auditMatches:true,worldExact:true,conserved:true,noDrops:/Test failed/.test(noDrops)}};
 };
 return {async collect(step,{signal}){if(closed)throw Error('owner jobs story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;const errors=[];try{activeHost?.close();}catch(error){errors.push(error);}try{await preparation;}catch{}for(const fn of cleanup.reverse()){try{await fn();}catch(error){errors.push(error);}}
 try{capture.finish();}catch(error){errors.push(error);}
 if(errors.length)throw new AggregateError(errors,'owner jobs cleanup/capture failed');},replay:()=>capture.info()};
}
