import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentSession} from '../src/agent-session.mjs';
const options={port:{async dispatch(){throw Error('unexpected model call');}},bindings:{},questState:q=>q};
async function setup() {
 // Construct the real private host boundary without reading an operator token.
 const previous=process.env.ADAPTER_TOKEN;
 let session;
 try {process.env.ADAPTER_TOKEN='fixture-only';session=new AgentSession();}
 finally {
  if(previous===undefined)delete process.env.ADAPTER_TOKEN;
  else process.env.ADAPTER_TOKEN=previous;
 }
 let connectorClosed=0,notified=0;
 session.connector.close=()=>{connectorClosed++;};
 const broken=await session.createVillagerHost({...options,observeStep:()=>{throw Error('capture write failed');}});
 const other=await session.createVillagerHost(options);
 session.listeners.add(()=>{notified++;});
 return {session,broken,other,counts:()=>({connectorClosed,notified})};
}
test('capture failure closes every private host, Connector and waiter without hiding fault',async()=>{
 const s=await setup();
 assert.doesNotThrow(()=>s.session.close());assert.equal(s.session.closed,true);
 assert.deepEqual(s.counts(),{connectorClosed:1,notified:1});
 assert.equal(s.other.snapshot().closed,true);assert.throws(()=>s.broken.snapshot(),/capture write failed/);
 assert.throws(()=>s.session.check(),/capture write failed/);
 assert.doesNotThrow(()=>s.session.close());
});
test('disconnect pump owns teardown capture failure and retains original disconnect',async()=>{
 const s=await setup();
 s.session.connector.connect=async()=>{};
 s.session.connector.next=async()=>{throw Error('injected disconnect');};
 await s.session.connect();await assert.doesNotReject(s.session.pump);
 assert.equal(s.session.closed,true);assert.deepEqual(s.counts(),{connectorClosed:1,notified:1});
 assert.equal(s.other.snapshot().closed,true);assert.throws(()=>s.session.check(),/injected disconnect/);
});
test('Connector and listener failures cannot skip remaining teardown listeners',()=>{
 const session=new AgentSession({close(){throw Error('connector close failed');}});let notified=0;
 session.listeners.add(()=>{throw Error('listener failed');});session.listeners.add(()=>{notified++;});
 assert.doesNotThrow(()=>session.close());assert.equal(notified,1);
 assert.throws(()=>session.check(),/connector close failed/);
});
