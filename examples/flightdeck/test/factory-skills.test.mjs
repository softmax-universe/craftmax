import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateSkill, installationPrediction } from '../factory-skills.mjs';
import { NativeTelemetry } from '../native-telemetry.mjs';
import { processFactory } from '../native-factory-skills.mjs';

import { fixture as gateFixture } from './factory-gate-fixture.mjs';
const ticket = 'a'.repeat(32);
const catalog = {skills:[{id:'goto',op:'mc.goto'}]};
const grounding = {observation_wire_json:JSON.stringify({pos:{x:10,y:70,z:10}})};
const dance = {id:'learned_dance',description:'A little flight dance',steps:[
  {skill:'goto',args_json:'{"x":12,"y":72,"z":10}'},
  {skill:'goto',args_json:'{"x":10,"y":70,"z":10}'}]};
test('Factory reconsiders null against primitives with explicit composition and observed grounding',async()=>{
  const prompts = [];
  const port = {async dispatch(m){prompts.push(JSON.parse(m.payload.prompt));
    return {kind:'llm.reply',correlation_id:m.correlation_id,payload:{reply:{skill:prompts.length===1?null:dance}}};}};
  assert.deepEqual(await generateSkill(port,ticket,{user_intent:'Do a little dance.'},catalog,grounding), {...dance,try_prediction:installationPrediction(dance)});
  assert.deepEqual(prompts.map(p=>p.composition_check),[false,true]);
  for(const p of prompts){
    assert.deepEqual(p.catalog,catalog); assert.deepEqual(p.grounding,grounding);
    assert.match(p.instruction,/3D flight.*dance.*spin.*patrol.*orbit/);
    assert.match(p.instruction,/fill_area\/place\/clear_area/);
  }
});
test('truly unavailable world support is rejected after two bounded attempts, provider errors are not rejection',async()=>{
  let calls = 0;
  assert.equal(await generateSkill({dispatch:async m=>{calls++;return {kind:'llm.reply',correlation_id:m.correlation_id,payload:{reply:{skill:null}}};}},ticket,{},catalog),null);
  assert.equal(calls,2);
  await assert.rejects(generateSkill({dispatch:async()=>({kind:'llm.reply',correlation_id:ticket,payload:{error:'timeout'}})},ticket,{},catalog),/generation failed/);
});
test('provider timeout through Factory processing remains a visible runtime failure',async()=>{
  const telemetry = new NativeTelemetry({emit(){}}); telemetry.ready();
  const updates = [];
  const context = {
    check(){},
    requestMemory:{snapshot:()=>({requests:[{id:ticket,factory_ticket_id:ticket,status:'waiting_for_factory'}]}),update:(...args)=>updates.push(args)},
    factoryWorker:async()=>{throw Error('provider timeout');},
    factory:async(id,command)=>{
      const record = command.op==='result' ? {state:'queued',request:{goal:'{}'}} : {state:command.op==='failed'?'failed':'building',failure:command.reason};
      telemetry.factoryRecord(id,record,1); return record;
    },
    tel:(method,...args)=>telemetry[method](...args),
  };
  await processFactory.call(context,1,'product');
  assert.equal(telemetry.coglets.get('factory').health,'failed');
  assert.equal(telemetry.coglets.get('factory').errors,1);
  assert.equal(telemetry.factory.get(ticket).status,'failed');
  assert.deepEqual(updates,[[ticket,'waiting_for_capability']]);
});
test('valid failed verdict keeps Factory healthy, runtime errors still fail it',()=>{
  const telemetry = new NativeTelemetry({emit(){}}); telemetry.ready();
  telemetry.factoryRecord(ticket,{state:'failed',failure:'requires_new_primitive_or_world_capability',request:{goal:'Unsupported world effect'}},1);
  assert.equal(telemetry.coglets.get('factory').health,'healthy');
  assert.equal(telemetry.coglets.get('factory').errors,0);
  assert.equal(telemetry.factory.get(ticket).status,'failed');
  telemetry.guestEvent({guest:'factory',from:'product',kind:'factory.command',ok:false,error:'coglet deadline'});
  assert.equal(telemetry.coglets.get('factory').health,'failed');
  assert.equal(telemetry.coglets.get('factory').errors,1);
});
test('five jumps synthesize all ten grounded waypoints, not an eight-step rejection', async () => {
  const jumps = {id:'learned_jump',description:'Five jumps',steps:Array.from({length:10},(_,i)=>({skill:'goto',args_json:JSON.stringify({x:10,y:i%2?70:72,z:10,r:1})}))};
  const port = {async dispatch(m) {
    const p = JSON.parse(m.payload.prompt);
    for (const word of ['jump','hop','bounce','bob','spin','circle','orbit','dance']) assert.ok(p.instruction.includes(word), word);
    assert.match(p.instruction,/ten goto steps/);
    assert.equal(m.payload.schema.properties.skill.anyOf[1].properties.steps.maxItems,32);
    return {kind:'llm.reply',correlation_id:m.correlation_id,payload:{reply:{skill:jumps}}};
  }};
  assert.deepEqual(await generateSkill(port,ticket,{user_intent:'Jump up and down five times'},catalog,grounding), {...jumps,try_prediction:installationPrediction(jumps)});
});
test('missing prediction is rejected without rehearsal or installation',async()=>{
  const f=gateFixture(dance); delete f.candidate.try_prediction;
  await processFactory.call(f.context,1,'product');
  assert.equal(f.events.length,0);
  assert.equal(f.commands.at(-1).reason,'gate_admission_failed');
});
test('broken candidate fails offline admission before live install',async()=>{
  const f=gateFixture({...dance,steps:[{skill:'invented',args_json:'{}'}]},{admitted:false});
  await processFactory.call(f.context,1,'product');
  assert.deepEqual(f.events.map(e=>e[0]),['gate.admit']);
  assert.equal(f.commands.at(-1).op,'failed');
});
test('live TryPrediction failure rolls back before announcing success',async()=>{
  const f=gateFixture(dance,{live:false});
  f.context.installedRecipes.set(dance.id,'previous');
  await processFactory.call(f.context,1,'product');
  assert.deepEqual(f.events.map(e=>e[0]),['gate.admit','factory.patch','factory.check','gate.score','factory.rollback']);
  assert.equal(f.events.at(-1)[1].previous_json,'previous');
  assert.equal(f.commands.at(-1).reason,'live_prediction_failed_rolled_back');
  assert.equal(f.context.installedRecipes.get(dance.id),'previous');
});
test('passing live try installs only after admission and scoring',async()=>{
  const f=gateFixture(dance);
  await processFactory.call(f.context,1,'product');
  assert.deepEqual(f.events.map(e=>e[0]),['gate.admit','factory.patch','factory.check','gate.score','factory.commit','install','face.say']);
  assert.equal(f.commands.at(-1).op,'done');
});
test('inconclusive or unavailable live scorer fails closed with rollback',async()=>{
  for (const mode of ['inconclusive','error']) {
    const f=gateFixture(dance);
    const original=f.context.host.gate;
    f.context.host.gate=async c=>{
      if(c.op==='gate.admit') return original(c);
      if(mode==='error') throw Error('score unavailable');
      return {verdict:{Inconclusive:{reason:'missing evidence'}}};
    };
    await processFactory.call(f.context,1,'product');
    assert.ok(f.events.some(e=>e[0]==='factory.rollback'));
    assert.ok(!f.events.some(e=>e[0]==='install'));
  }
});
test('Stop after patch leaves a trial for native cancel, never commits or announces it',async()=>{
  const f=gateFixture(dance); let stopped=false;
  f.context.check=()=>{if(stopped) throw Error('stopped');};
  const native=f.context.native;
  f.context.native=async (...args)=>{const result=await native(...args);if(args[2]==='factory.patch') stopped=true;return result;};
  await assert.rejects(processFactory.call(f.context,1,'product'),/stopped/);
  assert.equal(f.events.find(e=>e[0]==='factory.patch')[1].trial,true);
  assert.ok(!f.events.some(e=>['factory.commit','install','face.say'].includes(e[0])));
});
test('Stop during admission cannot promote a stale candidate' ,async()=>{
  const f=gateFixture(dance); let stopped=false;
  f.context.check=()=>{if(stopped) throw Error('stopped');};
  f.context.host.gate=async()=>{stopped=true;return {approved:true};};
  await assert.rejects(processFactory.call(f.context,1,'product'),/stopped/);
  assert.equal(f.events.length,0);
});
