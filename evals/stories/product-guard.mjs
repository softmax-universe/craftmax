// Real walking visitor, passive shipped GuardMindHost, mandatory owner custody.
// No fixture dispatch loop, fabricated receipts or live model I/O.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {StoryCapture,capturePath} from '../replay/story-capture.mjs';
import {isDeepStrictEqual} from 'node:util';
import {tmpdir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep,serverPos} from '../../driver/conformance/fixture.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
const REPORT='Someone entered your claim.'; // Independent authored expected display.
export function productGuardSession(story,{dataClass='minor',replayPath}={}){
 assert.equal(story.id,'US-GOL-03');
 assert.ok(process.env.CRAFTMAX_STATE&&path.isAbsolute(process.env.CRAFTMAX_STATE),'explicit owned fixture state required');
 assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'),'disposable loopback only');
 if(replayPath)replayPath=capturePath(replayPath);
 const cleanup=[];let preparation,closed=false,capture;
 const observeTransition=replayPath?(event,before,actual)=>{
  capture??=new StoryCapture(replayPath,{body:event.body,initialMemory:before,mind:'helper-guard'});
  if(!isDeepStrictEqual(capture.advance(event),actual)){capture.invalidate();throw Error('guard capture binding mismatch');}
 }:undefined;
 const run=async signal=>{
  const check=()=>{signal.throwIfAborted();if(closed)throw Error('guard story closed');};
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-guard-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass,kind:'golem'}).catch(e=>{throw new Error(`guard fixture: ${e.message}`);});check();
  assert.equal(f.data.capabilities.moves,'walk');
  const guest=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryVisitor',signal});
  cleanup.push(()=>guest.quit());
  await f.r.run('gamemode survival StoryVisitor');await f.r.run('tp StoryVisitor 10.5 78 0.5');
  await until(()=>guest.bot.entity.position.x>10);
  const ownerLines=[],guestLines=[];
  f.o.bot.on('messagestr',line=>ownerLines.push(line));guest.bot.on('messagestr',line=>guestLines.push(line));
  const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
  const outside=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.entities.some(e=>e.kind==='minecraft:player'&&e.player!==f.data.owner.player&&e.pos.x===10)).catch(e=>{throw new Error(`guard outside observation: ${e.message}`);});
  const guestId=outside.params.data.entities.find(e=>e.kind==='minecraft:player'&&e.player!==f.data.owner.player).player;
  const host=await f.session.createGuardHost(f.body,{claim,observeTransition});cleanup.push(()=>host.close());
  const before=await serverPos(f),health=guest.bot.health,inventory=structuredClone(f.initialState.inventory);
  const auditFile=path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  await f.r.run('forceload add 100 100 115 115');cleanup.push(()=>f.r.run('forceload remove 100 100 115 115'));
  assert.match(await f.r.run('clone -8 77 -8 7 84 7 100 77 100 replace force'),/cloned/);
  const reports=()=>ownerLines.filter(l=>l===`${f.data.name}: ${REPORT}`);
  const walk=async inside=>{
   check();await guest.bot.look(inside?Math.PI/2:-Math.PI/2,0,true);guest.bot.setControlState('forward',true);
   try{await until(()=>inside?guest.bot.entity.position.x<6.5:guest.bot.entity.position.x>10,5000);}finally{guest.bot.clearControlStates();}
   await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.entities.some(e=>e.player===guestId&&(inside?e.pos.x<8:e.pos.x>=9))).catch(e=>{throw new Error(`guard ${inside?'entry':'exit'} observation: ${e.message}`);});
   await host.flush();check();
  };
  // No report while outside. Each visit gets exactly one report despite fresh
  // observations; sparse absence never supplies a departure. Real outside state
  // rearms a second visit, without injecting reducer events.
  await sleep(500);await host.flush();assert.equal(reports().length,0);
  for(let visit=1;visit<=2;visit++){
   await walk(true);await until(()=>reports().length===visit);
   for(const target of [4.5,6,4.5]){
    const left=guest.bot.entity.position.x>target;
    await guest.bot.look(left?Math.PI/2:-Math.PI/2,0,true);guest.bot.setControlState('forward',true);
    try{await until(()=>left?guest.bot.entity.position.x<target:guest.bot.entity.position.x>target,5000);}finally{guest.bot.clearControlStates();}
    const s=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.entities.some(e=>e.player===guestId&&(left?e.pos.x<=4:e.pos.x>=6)&&e.pos.x<8));
    assert.deepEqual(s.params.data.inventory,inventory);await host.flush();
   }
   await sleep(500);assert.equal(reports().length,visit);
   await walk(false);await sleep(500);assert.equal(reports().length,visit);
  }
  host.close();await host.flush();check();
  const after=await serverPos(f);for(const axis of ['x','y','z'])assert.ok(Math.abs(after[axis]-before[axis])<.01);
  assert.equal(guest.bot.health,health);assert.deepEqual(guestLines.filter(l=>l.includes(REPORT)),[]);
  assert.match(await f.r.run('execute if blocks -8 77 -8 7 84 7 100 77 100 all'),/Test passed/);
  const sent=rows(trace).filter(r=>r.direction==='out'&&r.message.params?.body===f.body);
  assert.equal(sent.length,2,'passive host must issue only its two reports');
  const audit=rows(auditFile).slice(baseline);assert.equal(audit.length,2);
  for(const frame of sent){
   assert.equal(frame.message.method,'mc.reply');assert.equal(frame.message.params.args.text,REPORT);
   const received=rows(trace).filter(r=>r.direction==='in'&&r.message.id===frame.message.id&&r.message.result);
   assert.equal(received.length,1);const receipt=received[0].message.result;
   assert.equal(receipt.status,'done');assert.equal(receipt.code,'shown');assert.equal(receipt.evidence.shown,REPORT);
   const records=audit.filter(r=>(r.id??r.action?.id)===frame.message.id);assert.equal(records.length,1);assert.deepEqual(records[0].result,receipt);
  }
  assert.equal(new Set(sent.map(r=>r.message.id)).size,2);
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(guest.lastError,null);check();
  return {wire:{product:true,walking:f.data.capabilities.moves==='walk',visits:reports().length,textActions:sent.length,shown:sent.length,physicalActions:sent.filter(r=>r.message.method!=='mc.reply').length,violations:f.c.violations.length},
   owner:{reports:reports().length,visitorReports:guestLines.filter(l=>l.includes(REPORT)).length,healthUnchanged:guest.bot.health===health,positionUnchanged:['x','y','z'].every(axis=>Math.abs(after[axis]-before[axis])<.01)},
   server:{auditMatches:audit.length===sent.length,worldUnchanged:true,inventoryUnchanged:true,noPhysicalActions:sent.every(r=>r.message.method==='mc.reply')}};
 };
 return {async collect(step,{signal}){if(closed)throw Error('guard story closed');preparation??=run(signal);return (await preparation)[step.view];},
  async close(){closed=true;try{await preparation;}catch{}const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(e){errors.push(e);}}try{capture?.finish();}catch(e){errors.push(e);}if(errors.length)throw new AggregateError(errors,'guard cleanup failed');},
  replay:()=>capture?.info()??(replayPath?{status:'incomplete'}:undefined)};
}
