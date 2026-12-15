import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { generateSkill } from '../factory-skills.mjs';
import { processFactory } from '../native-factory-skills.mjs';
const ticket = 'a'.repeat(32);
import { persistentBehaviors } from '../test-support/persistent-behaviors.mjs';
for (const behavior of persistentBehaviors) test(`generic Factory trial accepts ${behavior.name}, not a finite built-in recipe`, async()=>{
  let calls=0;
  const script={...artifact(behavior.code),id:`learned_${behavior.name}`};
  const result=await generateSkill({async submitCapability(input){
    calls++;
    assert.equal(input.request.skill_name,behavior.name);
    assert.match(input.request.goal,new RegExp(behavior.intent));
    assert.equal(input.targetProfile.runtime_target,'js-sandbox-v1');
    assert.ok(input.targetProfile.primitives[behavior.op]);
    assert.ok(input.targetProfile.state_schema.properties.owner);
    return {proposal_id:'recorded-persistent-proposal',patch:script};
  }},ticket,{requested_capability:behavior.name,user_intent:behavior.intent},{},
  {observation_wire_json:JSON.stringify({pos:{x:10,y:70,z:10},owner:{pos:{x:10,y:70,z:10}}})});
  assert.deepEqual(result,script); // only returned after actual cooperative sandbox trial
  assert.equal(calls,1,'a cooperative persistent script must not need repair');
});
const artifact = code => ({kind:'script',id:'learned_jump',description:'Jump using live position',
  target:'js-sandbox-v1',params_schema:{type:'object'},code,max_trial_steps:64,
  digest:'sha256:'+createHash('sha256').update(code).digest('hex')});
const jumps = artifact('async function run(ctx,params){for(let i=0;i<5;i++){const p=ctx.state().pos; await ctx.act("mc.goto",{x:Math.round(p.x),y:Math.round(p.y)+2,z:Math.round(p.z),r:1});await ctx.act("mc.goto",{x:Math.round(p.x),y:Math.round(p.y),z:Math.round(p.z),r:1});}}');
test('Minecraft delegates synthesis and actual sandbox trial to Coglet, not static recipes',async()=>{
  const calls=[];
  const port={async submitCapability(input){calls.push(input);return {proposal_id:'proposal',patch:jumps};}};
  assert.deepEqual(await generateSkill(port,ticket,{requested_capability:'jump',user_intent:'jump five times'}, {},
    {observation_wire_json:JSON.stringify({pos:{x:10,y:70,z:10}})}),jumps);
  assert.equal(calls.length,1);assert.equal(calls[0].targetProfile.runtime_target,'js-sandbox-v1');
  assert.equal(calls[0].request.skill_name,'jump');
  assert.ok(calls[0].targetProfile.primitives['mc.follow']);
});
test('failed sandbox trial gets exactly one upstream repair and no local synthesis',async()=>{
  let calls=0;
  const port={async submitCapability(input){calls++;
    if(calls===2) assert.equal(input.request.trial_feedback.digest,artifact('async function run(ctx,p){}').digest);
    return {proposal_id:'proposal',patch:artifact('async function run(ctx,p){}')};}};
  await assert.rejects(generateSkill(port,ticket,{}),/trial failed/); assert.equal(calls,2);
});
test('install retains code host-side, guest sees only metadata and current request resumes immediately',async()=>{
  const events=[],updates=[],installed=[];
  const context={turnCorrelation:ticket,check(){},modelPort:{},factoryWorker:async()=>jumps,
    requestMemory:{snapshot:()=>({requests:[{id:ticket,factory_ticket_id:ticket,status:'waiting_for_factory',text:'jump'}]}),
      update:(...a)=>updates.push(a),install:s=>installed.push(s)},installedRecipes:new Map(),
    factory:async(_id,c)=>c.op==='result'?{state:'queued',request:{goal:'{"requested_capability":"jump"}'}}:{},
    host:{gate:async c=>c.op==='gate.admit'?{approved:true}:{verdict:{Passed:{}}}},
    run:async fn=>fn(),native:async(...a)=>events.push(a),tel(){},onAction(){},body:'body'};
  await processFactory.call(context,1,'user');
  const patch=JSON.parse(events.find(e=>e[2]==='factory.patch')[3].recipe_json);
  assert.equal(patch.kind,'script');assert.equal(patch.code,undefined);assert.equal(installed[0].code,jumps.code);
  assert.ok(events.some(e=>e[2]==='user.steer'));assert.equal(updates[0][1],'active');
});
test('historical installation must never restart an old request',async()=>{
  const events=[];
  const context={turnCorrelation:'b'.repeat(32),check(){},factoryWorker:async()=>jumps,
    requestMemory:{snapshot:()=>({requests:[{id:ticket,factory_ticket_id:ticket,status:'waiting_for_factory'}]}),update(){},install(){}},
    installedRecipes:new Map(),factory:async(_id,c)=>c.op==='result'?{state:'queued',request:{goal:'{}'}}:{},
    host:{gate:async c=>c.op==='gate.admit'?{approved:true}:{verdict:{Passed:{}}}},
    run:async fn=>fn(),native:async(...a)=>events.push(a),tel(){},onAction(){}};
  await processFactory.call(context,1,'user');assert.ok(!events.some(e=>e[2]==='user.steer'));
});
import { fixture as gateFixture } from './factory-gate-fixture.mjs';
const dance={id:'learned_dance',description:'Dance',steps:[{skill:'goto',args_json:'{"x":1,"y":70,"z":1}'}]};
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