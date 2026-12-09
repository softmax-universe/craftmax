import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Connector } from '../../connector/index.mjs';
import { endpoint, until, bodyId } from '../../connector/test/endpoint.mjs';
import { observeConnector, observeWireLog } from '../pip-e2e/observe.mjs';
import { commandDeck } from '../pip-e2e/deck.mjs';
import { stopLiveWriter } from '../pip-e2e/live.mjs';
test('wire action evidence distinguishes outgoing requests from passive notifications',async t=>{
  const e=await endpoint(t);const trace=[];
  const add=(type,data)=>trace.push({type,...data});
  const c=new Connector({servers:[e.config],log:row=>observeWireLog(row,add)});
  t.after(()=>c.stop());observeConnector(c,add);
  c.start();await until(()=>c.routes.size===1);
  trace.length=0; // Start measurement after hello/discovery, as live.send does.
  const result=await c.act('mc.stop',bodyId(1));
  e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{
    body:bodyId(1),seq:++e.latest.seq,at:Date.now(),data:{pos:{x:1,y:78,z:1},task:null,hp:20,inventory:[],owner:{online:true,away_work:'off'},near:[],scan:[],entities:[]}}}));
  await until(()=>trace.some(x=>x.type==='body_state'));
  assert.equal(trace.filter(x=>x.type==='action_request').length,1);
  assert.equal(trace.find(x=>x.type==='action_request').method,'mc.stop');
  assert.equal(trace.find(x=>x.type==='action_request').id,result.id);
  assert.equal(trace.filter(x=>x.type==='action_receipt').length,1);
  for(const row of [
    {direction:'to_runtime',message:{method:'mc.heard',params:{text:'hi'}}},
    {direction:'to_adapter',message:{method:'mc.state',params:{}}},
    {direction:'to_adapter',message:{id:'wrong-direction',result:{status:'done'}}},
  ])observeWireLog(row,add);
  assert.equal(trace.filter(x=>x.type==='action_request').length,1);
  assert.equal(trace.filter(x=>x.type==='action_receipt').length,1);
});
for(const code of [4001,4002,4003,1000])test(`actual established WS close ${code} is counted exactly once`,async t=>{
  const e=await endpoint(t,{hold:true});
  const c=new Connector({servers:[e.config]});t.after(()=>c.stop());
  const trace=[];observeConnector(c,(type,data)=>trace.push({type,...data}));
  c.start();await until(()=>c.routes.size===1);
  const active=c.act('mc.stop',bodyId(1));await until(()=>e.applications.length===1);
  e.latest.close(code);await until(()=>trace.some(x=>x.type==='disconnect'));
  assert.equal((await active).source,'local');
  c.stop();
  assert.equal(trace.filter(x=>x.type==='disconnect').length,1);
  assert.equal(trace.find(x=>x.type==='disconnect').generation,1);
  assert.equal(trace.filter(x=>x.type==='action_disposition').length,1);
  assert.equal(trace.find(x=>x.type==='action_disposition').result.code,'disconnected');
  assert.equal(c.health()[0].disabled,code>=4001);
});
test('quiescence retains late adapter receipts/state and true local retirement, not deliberate close',async t=>{
  const e=await endpoint(t,{hold:true});const c=new Connector({servers:[e.config]});t.after(()=>c.stop());
  const trace=[];const add=(type,data)=>trace.push({type,...data});observeConnector(c,add);
  c.on('action-outcome',s=>{if(s.source==='adapter')add('action_receipt',s);});
  c.start();await until(()=>c.routes.size===1);
  const active=c.act('mc.stop',bodyId(1));await until(()=>e.applications.length===1);
  await stopLiveWriter({cancel:async()=>{
    // An actual WS terminal reply arrives after cancellation begins.
    e.respond(e.latest,e.applications[0]);await active;
  },stop:()=>c.stop(),settle:async()=>assert.equal(c.health()[0].pending,0)});
  assert.equal(trace.filter(x=>x.type==='action_receipt').length,1);
  assert.equal(trace.filter(x=>x.type==='disconnect').length,0);
  assert.equal(trace.filter(x=>x.type==='action_disposition').length,0);
});
test('admission refusals have exactly one local outcome and no adapter receipt',async t=>{
  const e=await endpoint(t);const c=new Connector({servers:[e.config]});t.after(()=>c.stop());
  const trace=[];observeConnector(c,(type,data)=>trace.push({type,...data}));
  c.start();await until(()=>c.routes.size===1);
  const first=await c.act('mc.stop',bodyId(1));assert.equal(first.source,'adapter');
  for(const [op,args,expected] of [['mc.stop',{},'paced'],['mc.take',{x:1,y:1,z:1,item:'minecraft:dirt',count:1},'unsupported']]) {
    const r=await c.act(op,bodyId(1),args);assert.equal(r.result.code,expected);
    assert.equal(trace.filter(x=>x.id===r.id&&x.type==='action_disposition').length,1);
  }
  // Fresh connection clears pacing; no trusted text gate means no chat effect.
  c.stop();c.start();await until(()=>c.routes.size===1);
  const suppressed=await c.act('mc.reply',bodyId(1),{text:'hello'});
  assert.equal(suppressed.result.code,'text_suppressed');
  assert.equal(trace.filter(x=>x.id===suppressed.id).length,1);
  assert.equal(e.applications.length,1);assert.ok(trace.every(x=>x.type!=='action_receipt'));
});
for(const alreadyLost of [false,true])test(`AIDE teardown suppresses only a still-open owned socket (${alreadyLost})`,()=>{
  const ws=new EventEmitter();ws.readyState=alreadyLost?3:1;
  const bridge={ws,ready:true,thread:'t'};const trace=[];
  const deck=commandDeck(bridge,{add:(type,data)=>trace.push({type,...data})});
  deck.teardown();ws.emit('message',JSON.stringify({method:'chat.state',params:{thread:'t',busy:false}}));ws.emit('close');
  assert.equal(trace.filter(x=>x.type==='hud').length,1);
  assert.equal(trace.filter(x=>x.type==='disconnect').length,alreadyLost?1:0);
});
