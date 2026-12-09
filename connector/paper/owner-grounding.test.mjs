// Owned Paper + real Connector/AIDE sockets; inference is recorded only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import WebSocket from '../node_modules/ws/wrapper.mjs';
import {fixture,until,sleep,agree} from '../../driver/conformance/fixture.mjs';
import {setHand,blockViews} from '../../driver/conformance/blocks-fixture.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {Connector} from '../index.mjs';
import {Aide2Bridge} from '../aide2.mjs';
import {localRelay} from '../../examples/aide-command-deck/relay.mjs';
import {deckControls} from '../../examples/aide-command-deck/controls.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Sidecar} from '../../examples/aide-command-deck/sidecar.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {cases,groundingRequest} from '../test/owner-grounding-recording.mjs';

test('Paper deictic commands: exact dig, come, face pillar, no-target ask; game and Deck', {timeout:180000},async t=>{
  const f=await fixture(t);f.c.close();await f.c.whenClosed();
  const http=createServer();http.listen(0,'127.0.0.1');await once(http,'listening');
  const origin=`http://127.0.0.1:${http.address().port}`,workspace='owner-proof',token=randomUUID();
  const relay=localRelay(http,workspace,token);
  const endpoint=endpointConfig();
  const textRoot=mkdtempSync(join(tmpdir(),'owner-grounding-'));
  t.after(()=>rmSync(textRoot,{recursive:true,force:true}));
  const connector=new Connector({servers:[{id:'paper',...endpoint}],minIntervalMs:1,
    textSafety:{root:textRoot,context:body=>({owner:f.data.owner.player,custody:`proof:${body}:${bridge.epoch}`,
      available:body===f.body && bridge.ready,policy:{data_class:f.data.owner.data_class,
        owner_online:bridge.states.get(body)?.data.owner.online===true,reply_allowed:true,mode:'strict-allowlist'}})}});
  const bridge=new Aide2Bridge({connector,platformURL:origin,workspaceId:workspace,token,chatBody:f.body,chatOwner:f.data.owner.player,
    ownerChat:{send:p=>relay.request('chat.send',p),live:t=>relay.ready && relay.thread===t}});
  const backend=new WebSocket(origin.replace('http:','ws:')+`/v2/workspaces/${workspace}/aide/2/backend`,'aide.2');
  const received=[],answers=[],pending=new Map();let frontend;
  const send=m=>backend.send(JSON.stringify({frontend_id:frontend,message:m}));
  const request=(method,params)=>new Promise((resolve,reject)=>{
    const id=randomUUID(),timer=setTimeout(()=>{pending.delete(id);reject(Error('AIDE request timed out'));},20000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result);});
    send({jsonrpc:'2.0',id,method,params});
  });
  backend.on('message',data=>{
    const frame=JSON.parse(data);if(!frame.message)return;
    frontend=frame.frontend_id;const m=frame.message;
    if(m.method==='hello')send({jsonrpc:'2.0',id:m.id,result:{chat:{thread:'owner-thread',last_seq:0}}});
    else if(m.method==='chat.send'){received.push(m.params);send({jsonrpc:'2.0',id:m.id,result:{seq:received.length}});}
    else if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}
  });
  await once(backend,'open');backend.send(JSON.stringify({auth:{token}}));bridge.start();
  t.after(async()=>{bridge.stop();backend.terminate();relay.close();http.closeAllConnections();await new Promise(r=>http.close(r));});
  await until(()=>bridge.ready&&bridge.bodies.has(f.body)&&relay.ready,20000);
  const sidecar=new Sidecar();sidecar.pinThread('owner-thread');
  const controls=deckControls({sidecar,relay,connector,bridge,body:f.body,owner:f.data.owner.player});
  const shownChat=[];f.o.bot.on('messagestr',s=>shownChat.push(s));
  const port=createModelPort({backend:recordedBackend({directory:new URL('../test/recordings/owner-grounding/',import.meta.url)})});
  const pace=()=>sleep(Math.max(connector.servers.get('paper').bodyGap,connector.servers.get('paper').connectionGap)+30);
  for(const source of ['game','deck'])for(const sample of cases){
    await f.r.run('fill -2 78 1 4 81 4 air');
    await f.r.run('setblock 0 79 3 oak_log');
    // Start outside the owner's ray; come-here must cover actual distance.
    await f.r.run(`tp ${f.e.uuid} ${sample.name==='come'?'4.5 78 0.5':'2.5 79 1.5'}`);
    if(sample.name==='pillar')await setHand(f,'minecraft:dirt',2);
    const yaw=sample.name==='pillar'?-90:0,pitch=sample.name==='pillar'?32.3:['come','nothing'].includes(sample.name)?-90:0;
    // Teleport sets the authoritative server camera; wait for its client receipt.
    await f.r.run(`tp Owner 0.5 78 0.5 ${yaw} ${pitch}`);
    await until(()=>Math.abs(f.o.bot.entity.position.x-.5)<.01&&Math.abs(f.o.bot.entity.pitch+pitch*Math.PI/180)<.001);
    await pace();const before=received.length;
    if(source==='game')f.o.bot.chat(sample.line);else assert.equal((await controls.chat(sample.line)).accepted,true);
    const command=await until(()=>received[before]);
    const input=groundingRequest(source,command.text,command.context);
    assert.deepEqual(JSON.parse(input.prompt).owner_snapshot,JSON.parse(groundingRequest(source,sample.line,{owner_snapshot:sample.snapshot}).prompt).owner_snapshot);
    const response=await port.dispatch({kind:'llm.complete',correlation_id:source+sample.name,payload:input});
    assert.deepEqual(response.payload.reply,sample.reply);const decision=response.payload.reply;
    const expectedShown={break:'Target oak log at x=0, y=79, z=3.',come:'Owner position: x=0, y=78, z=0.',
      pillar:'Target cell: x=3, y=78, z=0.',nothing:'Which target do you mean? Look at it and try again.'}[sample.name];
    await pace();const chatStart=shownChat.length;
    const wording=(await request('act',{actuator:'mc_grounding',args:{body:f.body,
      command_id:command.context.command_id,selection:decision.selection}})).result;
    assert.equal(wording.source,'adapter',JSON.stringify(wording));
    assert.equal(wording.result.status,'done',JSON.stringify(wording));
    assert.equal(wording.result.code,'shown');
    assert.equal(wording.result.evidence.shown,expectedShown);
    await until(()=>shownChat.slice(chatStart).some(s=>s.includes(expectedShown)));
    assert.ok(sidecar.snapshot().chat.some(m=>m.receipt===true && m.source==='adapter' && m.command_id===command.context.command_id && m.text===expectedShown),
      'Deck renders receipt-proven shown wording for either ingress');
    let receipt=null;
    if(decision.kind==='action'){
      await pace();const reply=await request('act',{actuator:decision.op.replace('.','_'),args:{body:f.body,deadline_s:15,args:decision.args}});
      receipt=reply.result;assert.equal(receipt.source,'adapter');assert.equal(receipt.result.status,'done',JSON.stringify(receipt));
    }
    if(sample.name==='break'){await blockViews(f,{x:0,y:79,z:3},'minecraft:air');assert.deepEqual(receipt.result.evidence.changed,[{pos:{x:0,y:79,z:3},from:'minecraft:oak_log',to:'minecraft:air'}]);}
    if(sample.name==='come')await agree(f,{x:0,y:78,z:0},1.1);
    if(sample.name==='pillar')for(const y of [78,79])await blockViews(f,{x:3,y,z:0},'minecraft:dirt');
    if(sample.name==='nothing'){assert.equal(receipt,null);await blockViews(f,{x:0,y:79,z:3},'minecraft:oak_log');}
    answers.push({source,case:sample.name,snapshot:command.context.owner_snapshot,reply:decision.reply,shown:wording.result.evidence.shown,receipt});
    await f.r.run('fill 3 78 0 3 79 0 air');
  }
  assert.equal(answers.length,8);console.log(JSON.stringify({proof:'Paper + AIDE sockets + recorded decisions; not live accuracy',answers}));
});
