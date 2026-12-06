import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {AgentSession} from '../src/agent-session.mjs';
const example=n=>JSON.parse(fs.readFileSync(new URL(`../../spec/v0.1/examples/valid/${n}.json`,import.meta.url))).message;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await sleep(10);}throw Error('probe did not settle');}
for(const dataClass of ['minor','adult'])test(`paced superseded replies retire intentions at actual receiver ${dataClass}`,async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'reply-retirement-'));const old={...process.env};
 const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');let socket,seq=0;const received=[];
 const send=e=>{e.params.seq=++seq;e.params.at=Date.now();socket.send(JSON.stringify(e));};
 server.on('connection',ws=>{socket=ws;ws.on('message',raw=>{
  const m=JSON.parse(raw);
  if(m.method==='hello'){
   ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:example('hello.result').result}));
   const a=example('event.body.appeared');a.params.data.owner.data_class=dataClass;send(a);send(example('event.mc.state'));return;
  }
  received.push(m);ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
 });});
 Object.assign(process.env,{HOME:home,ADAPTER_PORT:String(server.address().port),MC_HOST:'127.0.0.1',ADAPTER_TOKEN:'synthetic-review-endpoint'});
 let s;
 try{
  s=await new AgentSession().connect();await until(()=>s.helpers.size===1);
  let calls=0;const body=s.body();
  const h=await s.createOwnerRepliesHost(body,{claim:{min:{x:-8,y:60,z:-8},max:{x:15,y:100,z:15}},allowed_blocks:['minecraft:dirt'],port:{dispatch(){calls++;throw Error('unexpected model');}}});
  const status=()=>{const e=example('event.mc.heard');e.params.data.text='Pip, status?';e.params.data.data_class=dataClass;send(e);};
  let waves=0;
  while(waves<3){
   // Hold pacing to exercise supersession before final admission.
   s.connector.pacer.lastConnection=performance.now()+100;
   for(let i=0;i<33;i++)status();waves++;
   await until(()=>s.history.filter(e=>e.method==='mc.heard').length===waves*33);await h.flush();
  }
  const first=Object.keys(h.snapshot().pending).length,priorFrames=received.length;
  status();await until(()=>s.history.filter(e=>e.method==='mc.heard').length===waves*33+1);await h.flush();await sleep(250);
  const after=Object.keys(h.snapshot().pending).length;
  console.log(JSON.stringify({probe:'real websocket status bursts',dataClass,waves,pendingBefore:first,pendingAfter:after,receiverFrames:received.length,framesAfterFinalRequest:received.length-priorFrames,modelCalls:calls,violations:s.connector.violations.length,fault:s.fault?.message??null}));
  assert.equal(first,0);assert.equal(after,0);assert.equal(received.length,priorFrames+1);assert.equal(calls,0);assert.equal(s.connector.violations.length,0);assert.equal(s.fault,null);
 }finally{s?.close();for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));for(const k of Object.keys(process.env))if(!(k in old))delete process.env[k];Object.assign(process.env,old);fs.rmSync(home,{recursive:true,force:true});}
});
