// Zero-network closed loop: real product/Factory/Face Wasm and authored model replies.
// This proves commits and recipe application, not live inference or Paper world behavior.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeProduct } from '../aide-command-deck/native-product.mjs';
import { RequestMemory } from '../aide-command-deck/request-memory.mjs';
import { NativeTelemetry } from '../aide-command-deck/native-telemetry.mjs';
import { Sidecar } from '../aide-command-deck/sidecar.mjs';
import { actionOutcome } from '../aide-command-deck/outcome.mjs';
import { checkFactoryReply } from '../aide-command-deck/test-support/check-factory-reply.mjs';
import { harness, fixture } from '../aide-command-deck/test/ui-harness.mjs';
const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion',import.meta.url));
const corr = '7'.repeat(32);
const details = {title:'Come then look',requested_capability:'come and look as one skill',user_intent:'come then look',why_missing:'missing composite skill',target_coglet:'memory/skills'};
const recipe = {id:'learned_come_look',description:'Come and look',steps:[{skill:'come',args_json:'{}'},{skill:'query',args_json:'{"what":"owner"}'}]};
test('unknown request -> committed Factory queue + waiting memory -> Factory patch -> Fast apply + ready announcement',async t => {
  const root = mkdtempSync(join(tmpdir(),'factory-loop-')); let product;
  t.after(async () => { await product?.close(); rmSync(root,{recursive:true,force:true}); });
  await promisify(execFile)(bin,['--init','--approve-bootstrap',join(root,'state')],{timeout:60000});
  const memory = new RequestMemory(join(root,'requests.json')), connector = new EventEmitter(), outputs = [], calls = [], prompts = [];
  connector.routes = new Map([['h_pip',{server:'paper',generation:1}]]);
  connector.act = async (op,_body,_args,options) => { assert.equal(options.admit()(),true); calls.push(op); return {source:'adapter',result:{status:'done',code:'done'}}; };
  const sidecar = new Sidecar();
  const telemetry = new NativeTelemetry({emit:(type,data)=>sidecar.emit(type,data),body:()=> 'h_pip',outcome:actionOutcome});
  telemetry.start(); let generated = false, generationError;
  product = new NativeProduct({connector,body:'h_pip',server:'paper',owner:'p_owner',bin,stateRoot:join(root,'state'),requestMemory:memory,telemetry,
    modelPort:{dispatch:async message => {
      if (message.payload.purpose === 'native-factory-skill') {
        generated = true;
        try {
        assert.equal(memory.snapshot().requests[0].status,'waiting_for_factory');
        const task = sidecar.view.native.factory.tasks[0];
        assert.equal(task.title,details.title);
        const ui = harness({boot:{...fixture(),native:sidecar.view.native}});
      await ui.$('factory-toggle').fire('click');
        assert.match(ui.$('factory-tasks').textContent,/Come then look/);
        assert.equal(JSON.parse(message.payload.prompt).ticket,memory.snapshot().requests[0].factory_ticket_id);
        return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply:{skill:recipe}}};
        } catch (error) { generationError = error; throw error; }
      }
      const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
      // Model completion IDs identify inference calls, not the owner request.
      const ownerRequest = prompts.length === 1 ? corr : '8'.repeat(32);
      assert.ok(prompt.recent_requests.some(r => r.id === ownerRequest && r.status === 'active'));
      const reply = prompts.length === 1 ? {reply:'Premature ticket claim must be suppressed',action:{skill:'request_capability',args_json:JSON.stringify(details)}}
        : prompts.length === 2 ? {reply:null,action:{skill:recipe.id,args_json:'{}'}} : {reply:'Done.',action:null};
      return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply}};
    }},onOutput:o=>outputs.push(o)});
  await product.boot();
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{owner:{player:'p_owner',online:true}}}}});
  await product.chat('Come then look as one new skill',{correlation_id:corr});
  if (generationError) throw generationError;
  assert.equal(generated,true); assert.deepEqual(calls,[]);
  assert.equal(memory.snapshot().requests[0].status,'completed');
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
  await product.chat('Use the new skill',{correlation_id:'8'.repeat(32)});
  assert.deepEqual(calls,['mc.goto','mc.query']);
  assert.ok(prompts[1].catalog.skills.some(s=>s.id===recipe.id));
});
