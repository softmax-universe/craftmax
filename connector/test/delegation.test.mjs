import test from 'node:test';
import assert from 'node:assert/strict';
import {Connector} from '../index.mjs';
import {Connector as Client} from '../../driver/src/client.mjs';
import {endpoint,until,bodyId} from './endpoint.mjs';
import {dispatchInstruction} from '../../minds/limits/dispatch.js';
const delegation={player:'p_00000002',epoch:'host-epoch-1'};

test('Connector preserves trusted attribution and rechecks after reentrant logging',async t=>{
  const e=await endpoint(t);let current=true,armed=false;
  const c=new Connector({servers:[e.config],minIntervalMs:1,log:({direction})=>{
    if(armed&&direction==='to_adapter')current=false;
  }});t.after(()=>c.stop());c.start();await until(()=>c.routes.size===1);
  const effect={kind:'mc.stop',body:bodyId(1),correlation_id:'host-stop',payload:{},delegation};
  const runtime={dispatchable:()=>current};
  assert.equal((await dispatchInstruction(runtime,c,effect)).source,'adapter');
  assert.deepEqual(e.applications[0].params.delegation,delegation);
  await new Promise(r=>setTimeout(r,300));armed=true;
  const blocked=await dispatchInstruction(runtime,c,effect);
  assert.equal(blocked.result.code,'authority_revoked');assert.equal(e.applications.length,1);
});

test('SDK retains attribution through pacing and suppresses a revoked queued frame',async t=>{
  const e=await endpoint(t);
  const c=new Client({url:e.config.url,token:e.config.token,pace:true});
  t.after(()=>c.close());await c.connect();
  let current=true;
  const effect={kind:'mc.stop',body:bodyId(1),correlation_id:'first',payload:{},delegation};
  const runtime={dispatchable:()=>current};
  await dispatchInstruction(runtime,c,effect);
  assert.deepEqual(e.applications[0].params.delegation,delegation);
  c.pacer.lastConnection=performance.now()+100;
  const pending=dispatchInstruction(runtime,c,{...effect,correlation_id:'queued'});
  current=false;
  await pending.catch(()=>{});
  assert.equal(e.applications.length,1);
});
