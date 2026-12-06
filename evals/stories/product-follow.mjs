// Actual vanilla-client walking, not teleport/set-position playback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {until,sleep,distance,serverPos} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {productFollowExpectations} from './product-follow-contract.mjs';
import {entityPosition} from '../../driver/conformance/entity-position.mjs';
import {StoryCapture,capturePath} from '../replay/story-capture.mjs';
import {isDeepStrictEqual} from 'node:util';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
async function ownerPosition(r){return entityPosition(await r.run('data get entity Owner Pos'));}
export function productFollowSession(story,{dataClass='minor',replayPath}={}){
 if(replayPath)replayPath=capturePath(replayPath);
 productFollowExpectations(story.id);const cleanup=[];let preparation,closed=false,capture;
 const observeTransition=replayPath?(event,before,actual)=>{
  capture??=new StoryCapture(replayPath,{body:event.body,initialMemory:before,mind:'small-jobs-product'});
  if(!isDeepStrictEqual(capture.advance(event),actual)){capture.invalidate();throw Error('product follow capture binding mismatch');}
 }:undefined;
 const run=async signal=>{
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-follow-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});cleanup.push(()=>f.o.bot.clearControlStates());
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const messages=[],teleports=[];f.o.bot.on('messagestr',s=>messages.push(s));
  // Setup teleport has already completed before acquiring these witnesses.
  await until(async()=>distance(f.o.bot.entity.position,await ownerPosition(f.r))<.2);
  const moved=()=>teleports.push(true);f.o.bot.on('forcedMove',moved);cleanup.push(()=>f.o.bot.off('forcedMove',moved));
  const h=await f.session.createSmallJobsHost(f.body,{observeTransition,claim:[{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}}]});assert.equal(h.start({kind:'follow',params:{}}).disposition,'admitted');
  const text='I will follow you at a distance of 3 blocks.';await until(()=>messages.includes(`${f.data.name}: ${text}`));
  const corners=[{x:5,z:0},{x:5,z:5},{x:-5,z:5},{x:-5,z:-5},{x:5,z:-5}];let corner=0;
  let clientPrevious=f.o.bot.entity.position.clone(),serverPrevious=await ownerPosition(f.r),clientTravel=0,serverTravel=0,samples=0;
  const V=f.o.bot.entity.position.constructor;
  const aim=async()=>{const target=corners[corner];await f.o.bot.lookAt(new V(target.x,f.o.bot.entity.position.y+f.o.bot.entity.height,target.z),true);};
  await aim();f.o.bot.setControlState('forward',true);
  const end=Date.now()+90000;
  while(clientTravel<100||serverTravel<100){
   signal.throwIfAborted();assert(Date.now()<end,'actual walking did not reach 100 blocks');h.snapshot();await sleep(150);
   const client=f.o.bot.entity.position.clone(),owner=await ownerPosition(f.r),helper=await serverPos(f),visible=f.o.entityByUuid(f.e.uuid);
   assert(visible,'helper disappeared during follow');
   assert(distance(client,visible.position)<=6,`client follow gap ${distance(client,visible.position)}`);
   assert(distance(owner,helper)<=6,`server follow gap ${distance(owner,helper)}`);
   const cd=distance(client,clientPrevious),sd=distance(owner,serverPrevious);assert(cd<3&&sd<3,'walking sample contains a discontinuity');
   clientTravel+=cd;serverTravel+=sd;clientPrevious=client;serverPrevious=owner;samples++;
   assert(client.x>=-7&&client.x<=7&&client.z>=-7&&client.z<=7,'walk left the owned claim');
   const target=corners[corner];if(Math.hypot(client.x-target.x,client.z-target.z)<.65){corner=corner===corners.length-1?1:corner+1;await aim();}
  }
  f.o.bot.clearControlStates();assert(samples>=50);assert.deepEqual(teleports,[],'teleport during actual walk');
  const stopped=await f.session.act('mc.stop',f.body,{},10);assert.equal(stopped.status,'done');assert.equal(stopped.code,'stopped');await sleep(200);
  const all=rows(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),follows=sent.filter(r=>r.message.method==='mc.follow'),textFrames=sent.filter(r=>r.message.method==='mc.reply');
  assert(follows.length>=3,'follow did not span several actual task deadlines');assert.equal(textFrames.length,1);assert.equal(textFrames[0].message.params.args.text,text);
  assert(sent.every(r=>['mc.follow','mc.reply','mc.stop'].includes(r.message.method)),'unexpected product action during follow');
  const audit=rows(auditFile).slice(baseline);
  for(const s of sent){const result=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),record=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(result.length,1);assert.equal(record.length,1);assert.deepEqual(record[0].result,result[0].message.result);}
  const shown=all.find(r=>r.direction==='in'&&r.message.id===textFrames[0].message.id&&r.message.result).message.result;assert.equal(shown.code,'shown');assert.equal(shown.evidence.shown,text);
  for(let x=-6;x<=6;x++)for(let z=-6;z<=6;z++){await blockViews(f,{x,y:77,z},'minecraft:stone');await blockViews(f,{x,y:78,z},'minecraft:air');}
  await handViews(f,null);assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);
  const views=productFollowExpectations(story.id);views.owner.walkedBlocks=clientTravel;views.server.walkedBlocks=serverTravel;views.wire.followActions=follows.length;views.wire.samples=samples;return views;
 };
 return {async collect(step,{signal}){if(closed)throw Error('follow story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}
  const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(error){errors.push(error);}}
  try{capture?.finish();}catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError(errors,'product follow cleanup/capture failed');
 },replay:()=>capture?.info()??(replayPath?{status:'incomplete'}:undefined)};
}
