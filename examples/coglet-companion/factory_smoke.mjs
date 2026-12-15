// Zero-network closed loop: real product/Factory/Face Wasm and authored model replies.
// This proves executable synthesis/installation and application, not live inference or Paper world behavior.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeProduct, NATIVE_PRODUCT_SOURCES } from '../flightdeck/native-product.mjs';
import { RequestMemory } from '../flightdeck/request-memory.mjs';
import { NativeTelemetry } from '../flightdeck/native-telemetry.mjs';
import { Sidecar } from '../flightdeck/sidecar.mjs';
import { actionOutcome } from '../flightdeck/outcome.mjs';
import { checkFactoryReply } from '../flightdeck/test-support/check-factory-reply.mjs';
import { harness, fixture } from '../flightdeck/test/ui-harness.mjs';
const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion',import.meta.url));
const corr = '7'.repeat(32);
const details = {title:'Dance',requested_capability:'dance',user_intent:'Do a little dance.',why_missing:'missing named dance skill',target_coglet:'memory/skills'};
const waypoints = [{x:12,y:72,z:10},{x:10,y:74,z:12},{x:8,y:72,z:10},{x:10,y:70,z:10}];
const recipe = {id:'learned_dance',description:'A little four-waypoint flight dance around the observed origin',
  steps:waypoints.map(pos=>({skill:'goto',args_json:JSON.stringify(pos)}))};
test('unknown request -> committed Factory queue + waiting memory -> Factory patch -> Fast apply + ready announcement',async t => {
  const root = mkdtempSync(join(tmpdir(),'factory-loop-')); let product;
  t.after(async () => { await product?.close(); rmSync(root,{recursive:true,force:true}); });
  await promisify(execFile)(bin,['--init','--approve-bootstrap',join(root,'state')],{timeout:60000});
  const memory = new RequestMemory(join(root,'requests.json')), connector = new EventEmitter(), outputs = [], calls = [], prompts = [];
  connector.routes = new Map([['h_pip',{server:'paper',generation:1}]]);
  connector.act = async (op,_body,args,options) => { assert.equal(options.admit()(),true); calls.push({op,args}); return {source:'adapter',result:{status:'done',code:'done',evidence:{pos:args}}}; };
  const sidecar = new Sidecar();
  const telemetry = new NativeTelemetry({emit:(type,data)=>sidecar.emit(type,data),body:()=> 'h_pip',outcome:actionOutcome});
  telemetry.start(); let generated = false, generationError, attempts = 0;
  product = new NativeProduct({connector,body:'h_pip',server:'paper',owner:'p_owner',bin,stateRoot:join(root,'state'),requestMemory:memory,telemetry,
    modelPort:{dispatch:async message => {
      if (message.payload.purpose === 'native-factory-skill') {
        generated = true;
        try {
        assert.equal(memory.snapshot().requests[0].status,'waiting_for_factory');
        const task = sidecar.view.native.factory.tasks[0];
        assert.equal(task.title,details.title);
        const boot = fixture();
        boot.status.body = 'h_pip';
        boot.bodies = [{body:'h_pip',name:'Pip'}];
        boot.state.bodies[0].body = 'h_pip';
        boot.native = sidecar.view.native;
        const ui = harness({boot});
        await ui.$('factory-toggle').fire('click');
        assert.match(ui.$('shared-factory').textContent,/Dance/);
        const input = JSON.parse(message.payload.prompt);
        const goal = JSON.parse(input.goal);
        assert.match(goal.grounding.observation_wire_json,/70/);
        assert.equal(input.target.runtime_target,'js-sandbox-v1');
        assert.ok(input.target.primitives['mc.goto']);
        attempts++;
        return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply:{
          outcome:'script',description:recipe.description,params_schema:{type:'object'},
          code:`async function run(ctx,params){for(const pos of ${JSON.stringify(waypoints)}){await ctx.act("mc.goto",pos);}}`,
        }}};
        } catch (error) { generationError = error; throw error; }
      }
      const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
      // Model completion IDs identify inference calls, not the owner request.
      const ownerRequest = corr;
      assert.ok(prompt.recent_requests.some(r => r.id === ownerRequest && r.status === 'active'));
      const reply = prompts.length === 1 ? {reply:'Premature ticket claim must be suppressed',action:{skill:'request_capability',args_json:JSON.stringify(details)}}
        : prompts.length === 2 ? {reply:null,action:{skill:recipe.id,args_json:'{}'}} : {reply:'Done.',action:null,disposition:'done'};
      return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply}};
    }},onOutput:o=>outputs.push(o)});
  await product.boot();
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{owner:{player:'p_owner',online:true}}}}});
  const state = {method:'mc.state',params:{body:'h_pip',data:{pos:{x:10,y:70,z:10},owner:{player:'p_owner',online:true}}}};
  connector.emit('notification',{server:'paper',message:state});
  // State notifications update presence; grounded observations use FSF ingress.
  await product.deliver({source:NATIVE_PRODUCT_SOURCES.world,kind:'world.observation',seq:1,correlation_id:corr,
    payload:{state:{wire_json:JSON.stringify(state)}}});
  await product.chat('Do a little dance.',{correlation_id:corr});
  if (generationError) throw generationError;
  assert.equal(generated,true); assert.equal(attempts,1);
  assert.deepEqual(calls,waypoints.map(args=>({op:'mc.goto',args})));
  // Script completion proves dispatch, not independent world verification. Keep
  // the product's uncertain fence rather than claiming the owner goal completed.
  assert.equal(memory.snapshot().requests[0].status,'failed');
  assert.ok(outputs.some(o=>o.type==='product.report' && o.action.args.status==='uncertain'));
  assert.equal(memory.snapshot().requests[0].resolution,'skill_ready');
  assert.equal(new RequestMemory(join(root,'requests.json')).snapshot().skills[0].id,recipe.id);
  assert.equal(sidecar.view.native.factory.tasks[0].state,'done');
  assert.ok(product.trace().some(e=>e.guest==='product' && e.kind==='factory.patch' && e.record_hash));
  const speech = outputs.filter(o=>o.type==='speech.speak_chunk').map(o=>o.action.args.text).join(' ');
  assert.match(speech,/filed a Factory ticket/); assert.match(speech,/skill is ready/); assert.doesNotMatch(speech,/Premature/);
  const filed = outputs.find(o => o.type === 'speech.speak_chunk' && /filed a Factory ticket/.test(o.action.args.text));
  await checkFactoryReply(filed.action.args.text);
  const ticket = memory.snapshot().requests[0].factory_ticket_id;
  assert.match(ticket, /^[a-f0-9]{32}$/);
  assert.ok(product.trace().some(e => e.kind === 'factory.ticket' && e.ticket === ticket));
  assert.equal(sidecar.view.native.factory.tasks[0].id, ticket);
  assert.ok(!speech.includes(ticket));
  assert.equal(prompts.length,2,'same owner turn resumes automatically after patch without inventing script verification');
  const resumedGoal = 'Do a little dance.\nOwner adjustment (supersedes conflicting earlier instructions): Factory installed learned_dance. Use it now to finish the original request: Do a little dance.';
  assert.equal(prompts[1].active_request,resumedGoal,'Factory steering preserves the original request and makes the installed skill available to the active goal');
  assert.ok(prompts[1].available_catalog.skills.some(s=>s.id===recipe.id));
  assert.ok(!prompts[1].catalog.skills.some(s=>s.id===recipe.id),'learned recipes must not mutate the cacheable standing catalog');
});