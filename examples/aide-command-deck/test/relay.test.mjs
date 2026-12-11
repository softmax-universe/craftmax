import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import WebSocket from '../../../connector/node_modules/ws/wrapper.mjs';
import {Connector} from '../../../connector/index.mjs';
import {Aide2Bridge} from '../../../connector/aide2.mjs';
import {endpoint,bodyId} from '../../../connector/test/endpoint.mjs';
import {localRelay,chatEventId} from '../relay.mjs';
import {Sidecar} from '../sidecar.mjs';
const wait = async predicate => {
  const end=Date.now()+10000;
  while(!await predicate()) {if(Date.now()>end)throw Error('Timed out');await new Promise(r=>setTimeout(r,5));}
};
test('frontend-first startup waits for backend before admitting real bridge hello', {timeout:20000},async t=>{
  const server=createServer();await once(server.listen(0,'127.0.0.1'),'listening');t.after(()=>server.close());
  const origin=`http://127.0.0.1:${server.address().port}`,workspace=randomUUID(),token=randomUUID();
  const relay=localRelay(server,workspace,token);t.after(()=>relay.close());
  const e=await endpoint(t),connector=new Connector({servers:[e.config],minIntervalMs:1});
  const bridge=new Aide2Bridge({connector,platformURL:origin,workspaceId:workspace,token,chatOwner:'p_19c2b04d'});
  t.after(()=>bridge.stop());bridge.start();
  await once(bridge.ws,'open');await new Promise(r=>setTimeout(r,30));
  assert.equal(bridge.running,true);assert.ok(!bridge.ready);
  assert.equal(bridge.ws.readyState,1,'frontend must remain connected while backend starts');
  const backend=new WebSocket(`${origin.replace('http','ws')}/v2/workspaces/${workspace}/aide/2/backend`,'aide.2');
  await once(backend,'open');let hellos=0;
  backend.on('message',data=>{
    const frame=JSON.parse(data);if(frame.message?.method!=='hello')return;
    hellos++;assert.equal(frame.message.params.app.id,'craftmax');
    backend.send(JSON.stringify({frontend_id:frame.frontend_id,message:{jsonrpc:'2.0',id:frame.message.id,result:{chat:{thread:'shared',last_seq:0}}}}));
  });
  backend.send(JSON.stringify({auth:{token}}));
  await wait(()=>bridge.ready && relay.ready);
  assert.equal(hellos,1);assert.equal(bridge.thread,'shared');
  const pending=Array.from({length:64},()=>relay.request('chat.history').catch(e=>e));
  assert.throws(()=>relay.request('chat.send',{text:'unsent'}),/capacity/);
  backend.close();for(const outcome of await Promise.all(pending))assert.match(outcome.message,/disconnected/);
});
test('authenticated local relay shares real bridge thread for UI and mc.heard, intercepts >64KiB history', {timeout:20000},async t=>{
  const server=createServer();await once(server.listen(0,'127.0.0.1'),'listening');
  t.after(()=>server.close());
  const origin=`http://127.0.0.1:${server.address().port}`,workspace=randomUUID(),token=randomUUID();
  const admitted=[];let applying=false;
  const store=new Sidecar(3),relay=localRelay(server,workspace,token,{limit:3,
    admitChat:id=>{if(applying)throw Error('Models are being applied');admitted.push(id);return receipt=>{if(receipt===undefined)admitted.push('refused:'+id);};},
    onThread:t=>store.pinThread(t),onNotice:m=>store.notice(m)});
  t.after(()=>relay.close());
  const backend=new WebSocket(`${origin.replace('http','ws')}/v2/workspaces/${workspace}/aide/2/backend`,'aide.2');
  await once(backend,'open');
  const frames=[];let front;
  const send=(id,message)=>backend.send(JSON.stringify({frontend_id:id,message}));
  backend.on('message',data=>{
    const f=JSON.parse(data);if(f.binding)return;
    frames.push(f);front=f.frontend_id;const m=f.message;
    if(m.method==='hello')send(front,{jsonrpc:'2.0',id:m.id,result:{chat:{thread:'shared',last_seq:0}}});
    if(m.method==='chat.send') {
      send(front,{jsonrpc:'2.0',id:m.id,result:{}});
      send(front,{jsonrpc:'2.0',method:'chat.message',params:{thread:'shared',message:{seq:frames.length,role:'user',text:m.params.text}}});
    }
    if(m.method==='chat.history')send(front,{jsonrpc:'2.0',id:m.id,result:{thread:'shared',messages:[{text:'x'.repeat(100000)}]}});
    if(m.method==='chat.cancel')send(front,{jsonrpc:'2.0',id:m.id,result:{cancelled:true}});
  });
  backend.send(JSON.stringify({auth:{token}}));
  const e=await endpoint(t);
  const owner=JSON.parse((await import('node:fs')).readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message.params.data.owner.player;
  const connector=new Connector({servers:[e.config],minIntervalMs:1});
  const bridge=new Aide2Bridge({connector,platformURL:origin,workspaceId:workspace,token,chatBody:bodyId(1),chatOwner:owner,
    ownerChat:{send:p=>relay.request('chat.send',p),live:t=>relay.ready && relay.thread===t}});
  t.after(()=>bridge.stop());bridge.start();
  const received=[];bridge.ws.on('message',data=>received.push(JSON.parse(data)));
  await wait(()=>bridge.ready && bridge.bodies.size===1);
  assert.equal(bridge.thread,'shared');assert.equal(store.thread,'shared');
  await relay.request('chat.send',{text:'deck steering'});
  connector.emit('notification',{server:e.config.id,message:{method:'mc.heard',params:{body:bodyId(1),at:Date.now(),data:{player:owner,text:'in-game steering'}}}});
  await wait(()=>frames.filter(f=>f.message.method==='chat.send').length===2);
  const chats=frames.filter(f=>f.message.method==='chat.send');
  assert.deepEqual(admitted,chats.map(f=>chatEventId('shared',f.message.id)),'both Deck and mc.heard reserve before dispatch');
  applying=true;
  assert.throws(()=>relay.request('chat.send',{text:'blocked Deck'}),/being applied/);
  bridge.ws.send(JSON.stringify({jsonrpc:'2.0',id:'blocked-game',method:'chat.send',params:{text:'blocked game'}}));
  await wait(()=>received.some(m=>m.id==='blocked-game'));
  assert.match(received.find(m=>m.id==='blocked-game').error.message,/being applied/);
  assert.equal(frames.filter(f=>f.message.method==='chat.send').length,2);
  applying=false;
  assert.equal(chats[0].frontend_id,chats[1].frontend_id);
  // Arrival at the backend is not settlement. Drain its ACK/notice before
  // deliberately filling all 64 pending slots (otherwise only 63 are free).
  await wait(()=>relay.notices.some(n=>n.params?.message?.text==='in-game steering'));
  const prior=bridge.grounding.latest.get(bodyId(1));
  const pending=Array.from({length:64},()=>relay.request('chat.history'));
  connector.emit('notification',{server:e.config.id,message:{method:'mc.heard',params:{body:bodyId(1),at:Date.now(),data:{player:owner,text:'refused game'}}}});
  assert.equal(bridge.grounding.latest.get(bodyId(1)),prior,'backend-facing refusal must preserve prior authority');
  await Promise.all(pending);
  assert.equal(frames.some(f=>f.message.params?.text==='refused game'),false);
  const start=frames.length;
  connector.emit('notification',{server:e.config.id,message:{method:'mc.heard',params:{body:bodyId(1),at:Date.now(),data:{player:owner,text:'before cancel'}}}});
  const cancelled=relay.request('chat.cancel');bridge.cancelGrounding();await cancelled;
  await wait(()=>frames.slice(start).some(f=>f.message.method==='chat.send'));
  assert.deepEqual(frames.slice(start).filter(f=>['chat.send','chat.cancel'].includes(f.message.method)).map(f=>f.message.method),['chat.send','chat.cancel']);
  assert.equal(bridge.grounding.latest.has(bodyId(1)),false,'no delayed game ingress revives cancelled authority');
  const history=await relay.request('chat.history');assert.equal(history.messages[0].text.length,100000);
  assert.deepEqual(await relay.request('chat.cancel'),{cancelled:true});
  await new Promise(r=>setTimeout(r,20));assert.equal(bridge.ready,true);
  assert.ok(!received.some(m=>m.id?.startsWith('deck:')),'internal response leaked onto bridge');
  assert.equal(frames.filter(f=>f.message.method==='hello').every(f=>f.message.params.app.id==='craftmax'),true);
  assert.ok(!frames.some(f=>f.message.params?.app?.id==='v4-demo'));
  for(let i=0;i<10;i++)send(front,{jsonrpc:'2.0',method:'chat.state',params:{thread:'shared',busy:false}});
  await wait(()=>relay.notices.length===3);assert.equal(relay.notices.length,3);
  const bad=new WebSocket(`${origin.replace('http','ws')}/v2/workspaces/${workspace}/aide/2/frontend`,'aide.2');
  await once(bad,'open');bad.send(JSON.stringify({auth:{token:'wrong'}}));
  assert.equal((await once(bad,'close'))[0],1008);
  assert.throws(()=>relay.request('hello'),/Only shared-thread/);
});
