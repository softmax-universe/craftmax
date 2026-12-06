import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,agree,until} from '../../driver/conformance/fixture.mjs';
import {once} from 'node:events';
import {setBlock,blockViews,inventory,query} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerInstruction} from '../../minds/instructions/index.js';
import {initialMemory,step} from '../../minds/programs/owner.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {context,from,to} from './owner-fixtures.mjs';

// fixture() resets terrain/position, but Paper preserves the returning owner's
// camera (including the preceding replies suite's activateEntity look). These
// authored recordings describe a horizontal, unobstructed ray. Set the actual
// client camera, never erase looking_at from the authenticated envelope/prompt.
async function faceClearRay(f) {
 await f.o.bot.look(0,0,true);
 await until(async()=>{
  const rotation=await f.r.run('data get entity Owner Rotation');
  const pitch=rotation.match(/, ([-\d.Ee+]+)f\]/)?.[1];
  return pitch!==undefined && Math.abs(Number(pitch))<0.0001;
 });
 // Mineflayer/Paper angle conversion can retain a sub-microdegree remainder.
 assert.ok(Math.abs(f.o.bot.entity.pitch)<0.000001);
}

// The physical reference place is ~1ms. Hold delivery of its REAL terminal
// receipt to deterministically exercise the unresolved controller slot. This
// is not a claim that chat physically overlapped the atomic block mutation.
test('T-JOB-programs grounded Paper preemption: real owner chat, held place receipt, come then stop',
 {skip:process.env.CRAFTMAX_PROGRAM_PAPER!=='1',timeout:120000},async t=>{
 const f=await fixture(t);
 await faceClearRay(f);
 let memory=initialMemory(f.body,f.data.owner.player,context),n=0,calls=0;
 const port=createModelPort({backend:recordedBackend({directory:new URL('./owner-recordings/',import.meta.url)})});
 const advance=e=>{const out=step({...e,body:f.body},memory);memory=out.memory;return out.actions;};
 const wire=async a=>{
  const r=await f.c.act(a.kind,f.body,a.payload,{id:a.correlation_id,deadline_s:30});
  assert.equal(r.result?.status,'done',JSON.stringify(r));return {kind:'mc.result',correlation_id:a.correlation_id,payload:r.result};
 };
 const flushReplies=async actions=>{for(const a of actions){assert.equal(a.kind,'mc.reply');await wire(a);}};
 const chat=async text=>{
  f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.heard');
  f.o.bot.chat(`/msg Pip ${text}`);
  const heard=await f.c.next(m=>m.method==='mc.heard'&&m.params.body===f.body&&m.params.data.text===text);
  assert.equal(heard.params.data.player,f.data.owner.player);
  assert.equal(heard.params.data.looking_at,null,'actual camera must match the authored scene');
  // Literal position on the actual authenticated envelope is part of the fixture
  // recording key. Unexpected motion/ray fails missing-recording, not reauthoring.
  let actions=advance(ownerInstruction(heard,`paper-owner-${++n}`));
  const request=actions.find(a=>a.kind==='llm.complete');
  if(request){calls++;actions=advance(await port.dispatch(request));}
  return actions;
 };
 const placing=async()=>{
  await inventory(f,[]);await setBlock(f,from,'minecraft:stone');await setBlock(f,to,'minecraft:air');
  let actions=await chat('move source to target');
  for(let i=0;i<3;i++) {
   assert.equal(actions.length,1);const a=actions[0];
   actions=advance(await wire(a));
   if(a.kind==='mc.goto') await agree(f,a.payload,1.5);
   if(a.kind==='mc.dig'){await blockViews(f,from,'minecraft:air');await inventory(f,[{item:'minecraft:stone',count:1}]);}
  }
  assert.equal(actions.length,1);assert.equal(actions[0].kind,'mc.place');
  const place=actions[0],receipt=await wire(place);
  assert.equal(receipt.payload.code,'placed');
  await blockViews(f,to,'minecraft:stone');await inventory(f,[]);
  assert.equal(memory.machine.inFlight.action.correlation_id,place.correlation_id);
  return receipt;
 };
 const receipt=await placing();
 let actions=await chat('come here');
 assert.equal(memory.machine.inFlight.action.kind,'mc.place');assert.ok(memory.machine.queued);
 assert.ok(actions.every(a=>a.kind==='mc.reply'));assert.match(actions[0].payload.text,/when the current act finishes/);
 await flushReplies(actions);
 assert.equal(memory.machine.inFlight.action.kind,'mc.place');
 actions=advance(receipt);assert.equal(actions.length,1);assert.equal(actions[0].kind,'mc.goto');
 const destination={x:0,y:78,z:0};assert.deepEqual(actions[0].payload,{...destination,r:1});
 actions=advance(await wire(actions[0]));assert.equal(memory.machine.job.status,'checking');
 await agree(f,destination,1.5);
 const observation=await query(f,'inventory');
 actions=advance({kind:'mc.state',payload:observation.state});assert.equal(memory.machine.job.status,'done');await flushReplies(actions);
 const late=await placing();
 actions=await chat('come here');await flushReplies(actions);assert.ok(memory.machine.queued);
 const callsBeforeStop=calls;
 actions=await chat('stop');assert.equal(calls,callsBeforeStop);
 assert.deepEqual(actions.map(a=>a.kind),['mc.stop','mc.reply']);assert.equal(memory.machine.queued,null);
 assert.equal(memory.machine.inFlight.action.kind,'mc.place','place receipt remains held at stop emission');
 const stopped=await wire(actions[0]);await wire(actions[1]);
 assert.deepEqual(advance(stopped),[]);assert.deepEqual(advance(late),[]);
 assert.equal(memory.machine.job.status,'stopped');assert.equal(memory.machine.inFlight,null);
 await blockViews(f,to,'minecraft:stone');await inventory(f,[]);assert.deepEqual(f.c.violations,[]);
 console.log('T-JOB-programs grounded Paper',JSON.stringify({scenarios:2,recordedCalls:calls,liveCalls:0,
  comeWaitedForExactReceipt:true,stopBeforeHeldPlaceReceipt:true,stopModelCalls:0,latePlaceIgnored:true,
  physicalOverlapClaimed:false,threeViews:true}));
});

test('T-JOB-programs Paper scene: inherited downward camera is real input, not a new recording',
 {skip:process.env.CRAFTMAX_PROGRAM_PAPER!=='1',timeout:30000},async t=>{
 const f=await fixture(t);
 // Recreate the preceding villager interaction's persisted rotation explicitly.
 await Promise.all([
  once(f.o.bot,'forcedMove',{signal:AbortSignal.timeout(5000)}),
  f.r.run('tp Owner 0 78 0 -45 16.35')
 ]);
 assert.match(await f.r.run('data get entity Owner Rotation'),/\[-45\.0f, 16\.35f\]/);
 const port=createModelPort({backend:recordedBackend({directory:new URL('./owner-recordings/',import.meta.url)})});
 const request=async id=>{
  f.o.bot.chat('/msg Pip move source to target');
  const heard=await f.c.next(m=>m.method==='mc.heard'&&m.params.body===f.body&&m.params.data.text==='move source to target');
  assert.equal(heard.params.data.player,f.data.owner.player);
  const out=step(ownerInstruction(heard,id),initialMemory(f.body,f.data.owner.player,context));
  assert.equal(out.actions.length,1);assert.equal(out.actions[0].kind,'llm.complete');
  return {heard:heard.params.data,action:out.actions[0]};
 };
 const dirty=await request('dirty-camera');
 assert.deepEqual(dirty.heard.looking_at,{x:4,y:77,z:4,block:'minecraft:stone'});
 await blockViews(f,dirty.heard.looking_at,'minecraft:stone');
 await assert.rejects(port.dispatch(dirty.action),error=>error.code==='MISSING_RECORDING'
  && error.message.includes('06c70dcbcdcce9d48b2493ff0dbc56ee961cf2c9a3cbbf1dbe9838e13842ff80'));
 await faceClearRay(f);
 const clean=await request('clean-camera');
 assert.equal(clean.heard.looking_at,null);
 assert.deepEqual(clean.heard.owner_pos,{x:0,y:78,z:0});
 assert.equal((await port.dispatch(clean.action)).kind,'llm.reply');
 assert.deepEqual(f.c.violations,[]);
 console.log('T-JOB-programs camera regression',JSON.stringify({dirtyRay:dirty.heard.looking_at,
  cleanRay:clean.heard.looking_at,unchangedRecording:true,liveCalls:0,threeViews:true}));
});
