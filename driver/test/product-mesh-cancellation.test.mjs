// Real product sockets; synthetic receipts, not Paper qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {AgentSession} from '../src/agent-session.mjs';
const example=n=>JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/${n}.json`,import.meta.url))).message;
const body='h_7f3a9c2e';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(predicate){for(let i=0;i<200;i++){if(predicate())return;await sleep(10);}throw Error('fixture observation deadline');}
async function endpoint(t,id){
 const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
 const f={server,frames:[],seq:0,stopAcks:[]};
 f.send=m=>f.ws.send(JSON.stringify(m));
 f.appear=(other=false)=>{
  const m=example('event.body.appeared');m.params.seq=++f.seq;m.params.at=Date.now();
  if(other)m.params.body='h_other';
  m.params.data.pos={x:1,y:78,z:0};m.params.data.kind='golem';m.params.data.capabilities.moves='walk';m.params.data.capabilities.inventory_stacks=9;
  f.send(m);
 };
 server.on('connection',ws=>{f.ws=ws;ws.on('message',raw=>{
  const m=JSON.parse(String(raw));
  if(m.method==='hello'){
   const result=example('hello.result').result;result.server=id;f.send({jsonrpc:'2.0',id:m.id,result});f.appear();return;
  }
  f.frames.push(m);
  if(m.method==='mc.stop'){
   f.stopAcks.push(()=>f.send({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  }else if(m.method==='mc.query')f.send({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'queried',note:'',evidence:{what:'inventory',inventory:[]}}});
  else if(m.method==='mc.reply')f.send({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}});
 });});
 const s=await new AgentSession(undefined,1000,{endpoint:{url:`ws://127.0.0.1:${server.address().port}`,token:'fixture-only'}}).connect();
 t.after(async()=>{s.close();for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));});
 await until(()=>s.helpers.size===1);
 return {...f,session:s,fixture:f};
}
async function setup(t,port){
 const home=mkdtempSync(join(tmpdir(),'mesh-cancel-')),old=process.env.HOME;process.env.HOME=home;
 t.after(()=>{process.env.HOME=old;rmSync(home,{recursive:true,force:true});});
 const a=await endpoint(t,'a'),b=await endpoint(t,'b');
 const host=await AgentSession.createBasementMeshHost({a:a.session,b:b.session},body,{source:'a',port:port??{dispatch:a=>({kind:'llm.reply',body,correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}})},
  claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},
  params:{origin:{x:0,y:78,z:0},staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}}});
 t.after(()=>host.close());return {a:a.fixture,b:b.fixture,session:a.session,host};
}
test('native owner Stop fences a pending mesh grounding response',async t=>{
 let release,entered=false;
 const port={dispatch:action=>{entered=true;return new Promise(resolve=>{release=()=>resolve({kind:'llm.reply',body,correlation_id:action.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}});});}};
 const {a}=await setup(t,port);
 const heard=example('event.mc.heard');heard.params.seq=++a.seq;heard.params.data.text='Pip, dig out a 5 x 5 basement under the house.';a.send(heard);
 await until(()=>entered);
 const stopped=example('event.body.stopped');stopped.params.seq=++a.seq;a.send(stopped);
 await until(()=>a.stopAcks.length===1);a.stopAcks[0]();release();await sleep(40);
 assert.deepEqual(a.frames.map(m=>m.method),['mc.stop']);
});

test('mesh explicit Stop waits for a real confirmation and shares cancellation',async t=>{
 const {a,session}=await setup(t);let settled=false;
 const stop=session.request('mc.stop',body,{}).then(r=>{settled=true;return r;});
 await until(()=>a.stopAcks.length===1);await sleep(30);assert.equal(settled,false);
 a.stopAcks[0]();assert.equal((await stop).result.code,'stopped');
 assert.equal((await session.request('mc.stop',body,{})).result.code,'stopped');
 assert.equal(a.frames.filter(m=>m.method==='mc.stop').length,1);
});
test('cross-helper owner revocation stops in-flight mesh work without waiting for its terminal',async t=>{
 const {a,session}=await setup(t);
 const heard=example('event.mc.heard');heard.params.seq=++a.seq;heard.params.data.text='Pip, dig out a 5 x 5 basement under the house.';a.send(heard);
 await until(()=>a.frames.some(m=>m.method==='mc.goto'));
 const other=example('event.body.appeared');other.params.body='h_other';other.params.seq=++a.seq;other.params.data.owner.data_class='minor';a.send(other);
 await until(()=>a.stopAcks.length===1);a.stopAcks[0]();
 assert.equal((await session.request('mc.stop',body,{})).result.code,'stopped');
 assert.equal(a.frames.filter(m=>m.method==='mc.stop').length,1);
});
test('revoked mesh cannot Stop an ABA replacement generation',async t=>{
 const {a,session}=await setup(t);a.appear();
 await until(()=>session.helpers.size===1);await sleep(50);
 await assert.rejects(session.request('mc.stop',body,{}),/physical controller generation unavailable/);
 assert.equal(a.frames.filter(m=>m.method==='mc.stop').length,0);
});
test('mesh cancellation refusal remains unconfirmed and is not retried',async t=>{
 const {a,session}=await setup(t);
 const stop=session.request('mc.stop',body,{});
 const rejected=assert.rejects(stop,/product cancellation unconfirmed/);
 await until(()=>a.stopAcks.length===1);
 const frame=a.frames.find(m=>m.method==='mc.stop');
 a.send({jsonrpc:'2.0',id:frame.id,result:{status:'rejected',code:'not_in_claim',note:'',evidence:{}}});
 await rejected;
 await assert.rejects(session.request('mc.stop',body,{}),/product cancellation unconfirmed/);
 assert.equal(a.frames.filter(m=>m.method==='mc.stop').length,1);
});
test('mesh preserves authenticated stuck sequence and rejects a wrong native task',async t=>{
 const {a,host,session}=await setup(t);
 const heard=example('event.mc.heard');heard.params.seq=++a.seq;heard.params.data.text='Pip, dig out a 5 x 5 basement under the house.';a.send(heard);
 await until(()=>a.frames.some(m=>m.method==='mc.goto'));
 const go=a.frames.find(m=>m.method==='mc.goto');
 const stuck=example('event.mc.stuck');stuck.params.seq=++a.seq;stuck.params.data.task='wrong-task';
 a.send(stuck);await sleep(30);
 assert.equal(a.frames.some(m=>m.method==='mc.stop'),false);
 stuck.params.seq=++a.seq;stuck.params.data.task=go.id;a.send(stuck);
 await until(()=>a.frames.some(m=>m.method==='mc.stop'));
 assert.equal(host.snapshot().observed.a,stuck.params.seq);
 assert.notEqual(host.snapshot().inner.core.job.status,'running');
 for(const ack of a.stopAcks)ack();
});
