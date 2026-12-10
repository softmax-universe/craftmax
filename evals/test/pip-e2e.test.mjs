import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge } from '../../connector/aide2.mjs';
import { WebSocketServer } from '../../driver/node_modules/ws/wrapper.mjs';
import { commandDeck } from '../pip-e2e/deck.mjs';
import { blockDiff, measure, runScenarios, until } from '../pip-e2e/evidence.mjs';
import { run, loadSuite, SCENARIO_IDS } from '../pip-e2e/run.mjs';
import { validateEvidence } from '../pip-e2e/judge.mjs';

test('all six scenarios execute the explicit fixture capture path, preserving provenance and ground damage',async()=>{
  const evidence=await run({fixture:true});
  validateEvidence(evidence);
  assert.equal(evidence.mode,'fixture');
  assert.deepEqual(evidence.scenarios.map(s=>s.id),SCENARIO_IDS);
  for(const s of evidence.scenarios){assert.equal(s.status,'completed');assert.equal(s.before.capturedCells,s.after.capturedCells);assert.equal(s.after.encoding,'sparse-air');assert.ok(s.trace.some(e=>e.type==='fixture_only'));}
  assert.ok(evidence.scenarios.at(-1).diff.some(d=>d.y===77&&d.after==='minecraft:air'));
  assert.equal(evidence.scenarios.at(-1).trace.filter(e=>e.type==='prompt_sent').length,2);
});
test('missing spend and HUD remain unknown, disconnects count, latency covers all prompts',()=>{
  assert.deepEqual(measure([],null),{disconnects:0,hudLatencyMs:null,tokens:null,usd:null});
  const trace=[{type:'prompt_sent',at:1},{type:'hud',at:10,busy:true},{type:'disconnect',at:11},{type:'hud',at:11.5,busy:false},{type:'prompt_sent',at:12}];
  assert.equal(measure(trace,{tokens:0,usd:0}).hudLatencyMs,null);
  trace.push({type:'hud',at:15,busy:true});
  assert.deepEqual(measure(trace,{tokens:0,usd:0}),{disconnects:1,hudLatencyMs:9,tokens:0,usd:0});
});
test('voxel diff refuses incomplete or duplicate layouts and retains door property changes',()=>{
  const bounds={min:{x:0,y:0,z:0},max:{x:0,y:0,z:0}};
  const before={bounds,blocks:[{x:0,y:0,z:0,block:'minecraft:oak_door',properties:{open:false}}]};
  const after=structuredClone(before);after.blocks[0].properties.open=true;
  assert.equal(blockDiff(before,after).length,1);
  assert.throws(()=>blockDiff(before,{bounds,blocks:[]}));
  assert.throws(()=>blockDiff(before,{bounds,blocks:[...before.blocks,...before.blocks]}));
});
test('timeout preserves trace and final layout, closes owned session once',async()=>{
  const suite=loadSuite();suite.scenarios=suite.scenarios.slice(0,1);let closed=0;
  const blocks=[];const snapshot={bounds:suite.arena,blocks};
  const trace=[];
  const evidence=await runScenarios(suite,{mode:'fixture',commit:'a'.repeat(40),openSession:async()=>({
    trace,reset:async()=>{},snapshot:async()=>snapshot,send:async()=>trace.push({type:'prompt_sent',at:1}),moveOwner:async()=>{},
    wait:async()=>{throw Object.assign(Error('secret error must not leak'),{code:'TIMEOUT'});},quiesce:async()=>{},usage:async()=>null,close:async()=>closed++,
  })});
  assert.equal(closed,1);assert.ok(evidence.scenarios[0].trace.length);
  assert.ok(!JSON.stringify(evidence).includes('secret error'));
  // Incomplete voxel capture overrides timeout with a capture error, never a pass.
  assert.equal(evidence.scenarios[0].status,'error');
});
test('real Aide2Bridge registers, sends NL chat once, scopes HUD thread, refuses replay after disconnect',async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
  const wire=[];let peer;
  server.on('connection',ws=>{
    peer=ws;
    ws.on('message',data=>{
      const m=JSON.parse(data);wire.push(m);
      if(m.auth){ws.send(JSON.stringify({binding:{version:'2',max_message_bytes:1048576}}));return;}
      if(m.method==='hello'){ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{chat:{thread:'thread-pip',last_seq:0}}}));return;}
      if(m.method==='chat.send'){
        for(const thread of ['foreign','thread-pip'])ws.send(JSON.stringify({jsonrpc:'2.0',method:'chat.state',params:{thread,busy:true}}));
        ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{thread:'thread-pip',seq:1}}));
        ws.send(JSON.stringify({jsonrpc:'2.0',method:'chat.state',params:{thread:'thread-pip',busy:false}}));
      }
    });
  });
  const connector=new Connector({servers:[]});
  const bridge=new Aide2Bridge({connector,platformURL:`http://127.0.0.1:${server.address().port}`,workspaceId:'owned-pip',token:'test-only'});
  t.after(async()=>{bridge.stop();for(const client of server.clients)client.terminate();await new Promise(resolve=>server.close(resolve));});
  bridge.start();await until(()=>bridge.ready,3000);
  const trace=[];const deck=commandDeck(bridge,{add:(type,data)=>trace.push({type,...data})});
  const text='Pip, build a 5x5 house with a door and roof';
  await deck.request('chat.send',{text});
  assert.equal(wire.filter(m=>m.method==='chat.send').length,1);
  assert.equal(wire.find(m=>m.method==='chat.send').params.text,text);
  assert.deepEqual(trace.filter(e=>e.type==='hud').map(e=>e.busy),[true,false]);
  peer.close(1008);await until(()=>!deck.healthy(),3000);
  await assert.rejects(deck.request('chat.send',{text}),/binding lost/);
  assert.equal(wire.filter(m=>m.method==='chat.send').length,1);
});
