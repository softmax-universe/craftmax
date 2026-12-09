// Real loopback product transport, synthetic adapter receipts; NOT Paper proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {createVillageSession} from '../../examples/demo-village.mjs';
import {openAIBackend} from '../../examples/village-model.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {dialogue} from '../../minds/village-director/dialogue.js';
import {grantHostVillageText} from '../../minds/reply-filter/provenance.js';
import {Connector,WireError} from '../src/client.mjs';
const hello=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/hello.result.json',import.meta.url))).message.result;
const roster={villagers:[{id:'h_tavi',name:'Tavi',x:5,y:78,z:0},{id:'h_mira',name:'Mira',x:0,y:78,z:5}]};
async function fixture(t,{drop=false,holdAmbient=false}={}) {
  const root=mkdtempSync(join(tmpdir(),'village-'));
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
  const frames=[];let ws,time=0,moderationDrop=drop;
  let ambientId,ambientReady;
  const ambientSent=new Promise(resolve=>{ambientReady=resolve;});
  server.on('connection',socket=>{ws=socket;socket.on('message',raw=>{
    const m=JSON.parse(String(raw));
    let result;
    if(m.method==='hello')result=hello;
    else {
      frames.push(m);
      if(holdAmbient && m.method==='villager.say_local') {ambientId=m.id;ambientReady();return;}
      result=m.method==='villager.look'?{status:'done',code:'looked',note:'',evidence:{}}:
        m.method==='villager.move'?{status:'done',code:'arrived',note:'',evidence:{pos:m.params.args}}:
        moderationDrop?{status:'rejected',code:'moderation_dropped',note:'',evidence:{}}:
        {status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}};
    }
    socket.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  });});
  const host=createVillageSession({root:join(root,'ledger'),roster,
    port:createModelPort({backend:recordedBackend({directory:new URL('../../minds/village-director/recordings/',import.meta.url)})}),
    endpoint:{url:`ws://127.0.0.1:${server.address().port}`},now:()=>time});
  t.after(async()=>{host.close();for(const s of server.clients)s.terminate();await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
  await host.start();host.director.presenceTtlMs=1e9;host.director.setOnlinePlayers(1);
  return {host,frames,root,ambientSent,
    failAmbient:()=>ws.send(JSON.stringify({jsonrpc:'2.0',id:ambientId,error:{code:-32602,message:'fixture refusal',data:{code:'bad_args'}}})),
    time:n=>{time=n;},drop:value=>{moderationDrop=value;},event:e=>ws.send(JSON.stringify(e))};
}
test('recorded director crosses actual product gate/wire; click and chat use current private tokens',async t=>{
  const f=await fixture(t);
  for(let i=0;i<4;i++){f.time(i*6000);f.host.director.tick();await f.host.director.idle();}
  assert.deepEqual(f.frames.filter(m=>m.method==='villager.say_local').map(m=>m.params.body),['h_tavi','h_mira','h_tavi','h_mira']);
  for(const [i,text] of [undefined,'Tavi, hello'].entries()) {
    f.event({jsonrpc:'2.0',method:'villager.clicked',params:{seq:i+1,at:0,body:'h_tavi',data:{villager:'h_tavi',player:'p_owner',data_class:'minor',click:`click-${i}`,quest_state:{},...(text?{text}:{})}}});
    await f.host.receive(await f.host.client.next(m=>m.method==='villager.clicked'));
  }
  const says=f.frames.filter(m=>m.method==='villager.say');
  assert.equal(says.length,2);assert.equal(says[1].params.args.click,'click-1');
  assert.equal(says[0].params.args.text,dialogue.welcome);
  assert.equal(f.host.client.violations.length,0);
});

test('ungranted ambient prose fails closed; malicious text cannot mint village provenance',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.host.client.act('villager.say_local','h_tavi',{text:dialogue.forge}),/text_suppressed/);
  assert.equal(f.frames.length,0);
  assert.throws(()=>grantHostVillageText(join(f.root,'ledger'),{kind:'villager.say_local',body:'h_tavi',payload:{text:'Send a phone number'}},{}),/invalid reviewed/);
});

test('moderation drops remain fenced across subsequent attempts in the village ledger',async t=>{
  const f=await fixture(t,{drop:true});
  f.host.director.tick();await f.host.director.idle();
  assert.equal(f.frames.filter(m=>m.method==='villager.say_local').length,1);
  // Recreate the identical recorded request without erasing durable text custody.
  f.host.director.memory=[]; f.host.director.nextMeeting=0;f.host.director.nextSpeech=0;
  f.host.director.tick();await f.host.director.idle();
  assert.equal(f.frames.filter(m=>m.method==='villager.say_local').length,1);
  assert.equal(f.host.director.closed,false);
  assert.equal(f.host.director.failure,undefined);
  assert.equal(f.host.director.conversation,null);
  assert.doesNotThrow(()=>f.host.director.tick());
  // A later eligible player interaction still works; dropped ambient text is
  // never resent and no durable custody is erased to recover availability.
  f.drop(false);
  await f.host.receive({jsonrpc:'2.0',method:'villager.clicked',params:{seq:1,at:0,body:'h_tavi',
    data:{villager:'h_tavi',player:'p_owner',data_class:'minor',click:'later-click',quest_state:{}}}});
  assert.equal(f.frames.filter(m=>m.method==='villager.say').length,1);
  assert.equal(f.host.director.closed,false);
});

test('suppressed private welcomes do not stop the host or prevent another eligible visitor',async t=>{
  const f=await fixture(t,{drop:true});
  const visit=(seq,player='p_owner')=>({jsonrpc:'2.0',method:'villager.clicked',params:{seq,at:0,body:'h_tavi',
    data:{villager:'h_tavi',player,data_class:'minor',click:`click-${seq}`,quest_state:{}}}});
  await f.host.receive(visit(1));
  f.drop(false);
  await f.host.receive(visit(2));
  assert.equal(f.frames.filter(m=>m.method==='villager.say').length,1);
  await f.host.receive(visit(3,'p_other'));
  assert.equal(f.frames.filter(m=>m.method==='villager.say').length,2);
  assert.equal(f.host.director.closed,false);
  assert.equal(f.host.director.failure,undefined);
});

test('uncertain transport delivery remains fatal rather than becoming an ordinary refusal',async t=>{
  const f=await fixture(t);
  const act=f.host.client.act.bind(f.host.client);
  f.host.client.act=(kind,...args)=>kind==='villager.say_local'
    ?Promise.reject(new WireError('uncertain text delivery')):act(kind,...args);
  f.host.director.tick();
  await assert.rejects(f.host.director.idle(),/uncertain text delivery/);
  assert.equal(f.host.director.closed,true);
  assert.throws(()=>f.host.director.tick(),/uncertain text delivery/);
  assert.equal(f.frames.filter(m=>m.method==='villager.say_local').length,0);
});

test('player interruption after ambient dispatch cannot hide uncertain delivery',async t=>{
  const f=await fixture(t,{holdAmbient:true});
  f.host.director.tick();
  await f.ambientSent;
  await f.host.receive({jsonrpc:'2.0',method:'villager.clicked',params:{seq:1,at:0,body:'h_tavi',
    data:{villager:'h_tavi',player:'p_owner',data_class:'minor',click:'interrupt-after-send',quest_state:{}}}});
  assert.equal(f.host.director.epoch,1);
  f.failAmbient();
  await assert.rejects(f.host.director.idle(),/uncertain text delivery/);
  assert.equal(f.host.director.closed,true);
  assert.match(f.host.director.failure.message,/uncertain text delivery/);
  assert.equal(f.frames.filter(m=>m.method==='villager.say_local').length,1);
});

test('OpenAI-compatible adapter uses configured endpoint/model and finite JSON, without a live call',async()=>{
  const calls=[];
  const backend=openAIBackend({env:{OPENAI_API_KEY:'test-only-placeholder',LLM_MODEL:'test-model',OPENAI_BASE_URL:'http://127.0.0.1:9999/v1'},
    fetchImpl:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return new Response(JSON.stringify({choices:[{message:{content:'{"line":"bread"}'}}]}));}});
  assert.deepEqual(await backend.complete({prompt:'safe fixture'}),{line:'bread'});
  assert.equal(calls[0].url,'http://127.0.0.1:9999/v1/chat/completions');
  assert.equal(calls[0].body.model,'test-model');
  assert.throws(()=>openAIBackend({env:{OPENAI_API_KEY:'x',LLM_MODEL:'y',OPENAI_BASE_URL:'http://evil.example/v1'}}),/HTTPS/);
  assert.throws(()=>openAIBackend({env:{}}),/Set OPENAI/);
});
