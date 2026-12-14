// Transport/UI unit proof with a fake committed host; real Wasm proof is factory_smoke.mjs.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { NativeProduct } from '../native-product.mjs';
import { RequestMemory } from '../request-memory.mjs';
import { NativeTelemetry } from '../native-telemetry.mjs';
import { Sidecar } from '../sidecar.mjs';
import { harness, fixture } from './ui-harness.mjs';
const ticket = '3'.repeat(32), correlation = '1'.repeat(32);
const details = {title:'Follow mobs', requested_capability:'follow a cow', user_intent:'follow that cow',
  why_missing:'Only owner follow is installed', target_coglet:'product'};

test('unsupported request commits Factory ticket, projects queue and retains waiting status in L4', async t => {
  const connector = new EventEmitter(), memory = new RequestMemory(), sidecar = new Sidecar();
  connector.routes = new Map([['h_pip',{server:'paper'}]]);
  connector.act = () => assert.fail('unsupported request must not reach Minecraft');
  const telemetry = new NativeTelemetry({emit:(type,data)=>sidecar.emit(type,data),body:()=> 'h_pip'});
  sidecar.emit('state.update',{status:{body:'h_pip'}});
  telemetry.start();
  let emit, record, filed = false, panelChecked = false;
  const host = {productBase:'a'.repeat(64), boot:async()=>{}, close(){}, trace:()=>[],
    async command(id, command) {
      assert.equal(id,ticket);
      if (command.op === 'submit') {
        assert.deepEqual(JSON.parse(command.request.goal),details);
        record = {state:'queued',request:command.request}; filed = true;
      }
      if (command.op === 'building') record = {...record,state:'building'};
      return structuredClone(record);
    },
    async event(guest,event) {
      if (event.kind === 'user.request') emit({guest,type:'factory.request',action:{id:ticket,correlation_id:correlation,
        args:{op:'factory.request',args_json:JSON.stringify(details)}}});
      if (event.kind === 'body.receipt') {
        assert.equal(filed,true);
        assert.equal(JSON.parse(event.payload.outcome_json).result.evidence.ticket_id,ticket);
      }
    }};
  const product = new NativeProduct({connector,body:'h_pip',server:'paper',owner:'p_owner',requestMemory:memory,telemetry,
    modelPort:{dispatch:()=>assert.fail('no planner in transport unit test')},
    createHost(options){emit=options.onOutput;return host;},
    factoryWorker:async()=>{
      assert.equal(memory.snapshot().requests[0].status,'waiting_for_factory');
      assert.equal(memory.snapshot().requests[0].factory_ticket_id,ticket);
      const ui = harness({boot:{...fixture(),...sidecar.snapshot()}});
      await ui.$('factory-toggle').fire('click');
      assert.match(ui.$('shared-factory').textContent,/Follow mobs/);
      panelChecked = true;
      return null; // World/entity support cannot be invented by a data recipe.
    }});
  t.after(()=>product.close());
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{owner:{player:'p_owner',online:true}}}}});
  await product.chat('follow that cow',{correlation_id:correlation});
  assert.equal(panelChecked,true);
  assert.equal(memory.snapshot().requests[0].status,'waiting_for_capability');
  const prompt = JSON.parse(product.recallPrompt('{}'));
  assert.equal(prompt.recent_requests[0].factory_ticket_id,ticket);
  assert.equal(prompt.recent_requests[0].status,'waiting_for_capability');
});

test('recent requests retain explicit statuses and bounded history', () => {
  const memory = new RequestMemory();
  for(let i=0;i<30;i++) memory.start(String(i),'request '+i);
  assert.equal(memory.snapshot().requests.length,24);
  for(const status of ['active','completed','waiting_for_factory','waiting_for_capability','failed','cancelled']) {
    memory.update('29',status,{factory_ticket_id:ticket});
    assert.equal(memory.snapshot().requests.at(-1).status,status);
  }
  assert.throws(()=>memory.update('29','done'),/invalid request status/);
});