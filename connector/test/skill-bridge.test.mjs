// Real loopback AIDE/Connector sockets, synthetic Adapter world (not Paper).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { WebSocketServer } from 'ws';
import { Aide2Bridge, registration } from '../aide2.mjs';
import { Connector } from '../index.mjs';
import { SkillController } from '../skill-controller.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('public AIDE actuator learns live-only route, duplicate IDs do not replay, next request reuses',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'skill-bridge-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const body=bodyId(1),owner='p_19c2b04d';
  const e=await endpoint(t,{ops:['mc.goto','mc.query','mc.stop'],limits:{actions_per_s_body:1000,actions_per_s_connection:1000}});
  let pos={x:0,y:64,z:0};
  e.respond=(ws,m)=>{
    if(m.method==='mc.goto')pos={x:m.params.args.x,y:m.params.args.y,z:m.params.args.z};
    const result={status:'done',code:m.method==='mc.goto'?'arrived':'queried',note:'',evidence:m.method==='mc.goto'?{pos}:{what:'inventory',inventory:[]}};
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
    ws.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{body,seq:++ws.seq,at:Date.now(),data:{pos,hp:20,inventory:[],owner:{player:owner,online:true,stop_epoch:'fixture-epoch'},task:null,near:[],scan:[],entities:[]}}}));
  };
  const relay=new WebSocketServer({host:'127.0.0.1',port:0});await once(relay,'listening');
  t.after(async()=>{for(const ws of relay.clients)ws.terminate();await new Promise(resolve=>relay.close(resolve));});
  let backend;const frames=[];
  relay.on('connection',ws=>{
    backend=ws;ws.once('message',()=>{
      ws.send(JSON.stringify({binding:{frontend_id:'fixture',version:'2',max_message_bytes:1048576}}));
      ws.send(JSON.stringify({jsonrpc:'2.0',id:'presence',method:'aide.presence',params:{present:true}}));
      ws.on('message',data=>{
        const m=JSON.parse(data);frames.push(m);
        if(m.method==='hello')ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{chat:{thread:'fixture-thread'}}}));
      });
    });
  });
  const connector=new Connector({servers:[e.config],minIntervalMs:1});
  const bridge=new Aide2Bridge({connector,platformURL:`http://127.0.0.1:${relay.address().port}`,workspaceId:'fixture',token:'fixture',chatBody:body,chatOwner:owner,reconnectMs:20,timeoutMs:1000});
  bridge.skillController=new SkillController({connector,body,owner,synthesizedDir:dir,registration:()=>registration(connector),isLive:()=>bridge.ready&&bridge.bodies.get(body)?.owner.player===owner});
  let controllerError;
  const run=bridge.skillController.run.bind(bridge.skillController);
  bridge.skillController.run=async input=>{try{return await run(input);}catch(e){controllerError=e;throw e;}};
  t.after(()=>{bridge.skillController.close();bridge.stop();});bridge.start();
  await until(()=>bridge.ready&&connector.routes.has(body)&&frames.some(m=>m.method==='hello'&&m.params.actuators.some(a=>a.name==='mc_learn_route')));
  const args={body,waypoints:[{x:5,y:64,z:0},{x:9,y:64,z:3}]};
  async function request(id){
    const start=frames.length;
    backend.send(JSON.stringify({jsonrpc:'2.0',id,method:'act',params:{actuator:'mc_learn_route',args}}));
    await until(()=>frames.slice(start).some(m=>m.id===id&&!m.method));
    return frames.slice(start).find(m=>m.id===id&&!m.method);
  }
  const first=await request('learn');assert.equal(first.result?.result.kind,'synthesized',JSON.stringify(first));
  const receipt=first.result.result.receipts.find(r=>r.result.code==='arrived');
  assert.ok(e.applications.some(m=>m.id===receipt.id&&m.method==='mc.goto'));
  assert.equal(e.applications.filter(m=>m.method==='mc.goto').length,2);
  const duplicate=await request('learn');assert.deepEqual(duplicate,first);assert.equal(e.applications.filter(m=>m.method==='mc.goto').length,2);
  const reuse=await request('reuse');assert.equal(reuse.result?.result.kind,'reused',`${JSON.stringify(reuse)} ${controllerError?.stack??''}`);assert.equal(e.applications.filter(m=>m.method==='mc.goto').length,4);
  assert.deepEqual(pos,args.waypoints.at(-1));assert.equal((await readdir(dir)).filter(f=>f.endsWith('.json')).length,1);
});
