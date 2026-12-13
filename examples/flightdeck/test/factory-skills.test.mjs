import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateSkill } from '../factory-skills.mjs';
import { NativeTelemetry } from '../native-telemetry.mjs';
import { processFactory } from '../native-factory-skills.mjs';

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
  assert.deepEqual(await generateSkill(port,ticket,{user_intent:'Do a little dance.'},catalog,grounding),dance);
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
  assert.deepEqual(await generateSkill(port,ticket,{user_intent:'Jump up and down five times'},catalog,grounding),jumps);
});
