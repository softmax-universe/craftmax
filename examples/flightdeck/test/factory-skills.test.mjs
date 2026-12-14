import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { generateSkill } from '../factory-skills.mjs';
import { processFactory } from '../native-factory-skills.mjs';
const ticket = 'a'.repeat(32);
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
