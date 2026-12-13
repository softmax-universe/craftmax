import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Session} from '../state.mjs';
import {DeckClient} from '../client.mjs';
import {terminalLog} from '../output.mjs';
const focus=(s,active=true)=>s.device({type:'focus',active});
const start=(s,id=1)=>s.device({type:'start',id});
const partial=(s,text,id=1)=>s.device({type:'partial',id,text});
const final=(s,text,id=1)=>s.device({type:'transcript',id,text});
function harness(client={chat:async text=>({accepted:true,text})},options={}) {
  const logs=[];const s=new Session({client,log:(...args)=>logs.push(args),...options});
  return {s,logs};
}
async function server(t,handler) {
  const s=createServer(handler);await once(s.listen(0,'127.0.0.1'),'listening');
  t.after(()=>{s.closeAllConnections();s.close();});return `http://127.0.0.1:${s.address().port}`;
}
test('partials update Listening only: never submit; final posts once to real /api/chat, no WAV',async t=>{
  const calls=[];const origin=await server(t,async(req,res)=>{

    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    calls.push({url:req.url,method:req.method,origin:req.headers.origin,type:req.headers['content-type'],body:JSON.parse(Buffer.concat(chunks))});
    res.setHeader('content-type','application/json');res.end(JSON.stringify({accepted:true}));
  });
  const {s,logs}=harness(new DeckClient({origin}));t.after(()=>s.close());focus(s);start(s);
  partial(s,'build');partial(s,'build a tower');assert.equal(calls.length,0);
  assert.deepEqual(logs.slice(-2),[['Listening: "build"',{partial:true}],['Listening: "build a tower"',{partial:true}]]);
  final(s,'build a tower');final(s,'duplicate');partial(s,'late');await s.pending;
  assert.deepEqual(calls.filter(c=>c.url!=='/api/voice/hud'),[{url:'/api/voice/prewarm',method:'POST',origin,type:'application/json',body:{}},
    {url:'/api/chat',method:'POST',origin,type:'application/json',body:{text:'build a tower',source:'voice',timing:s.timing}}]);
  assert.equal(logs.at(-1)[0],'You: "build a tower" (sent to Pip)');
});
test('stale/foreign/focus-lost/cancelled/closed partials and finals never admit',async()=>{
  const calls=[];const {s,logs}=harness({chat:async text=>{calls.push(text);return {accepted:true,text};}});
  final(s,'orphan');focus(s);start(s);partial(s,'good');focus(s,false);
  const count=logs.length;partial(s,'blurred');final(s,'blurred');assert.equal(logs.length,count);
  focus(s);start(s,2);partial(s,'stale',1);final(s,'stale',1);s.device({type:'cancel',id:2});final(s,'cancelled',2);
  start(s,3);start(s,4);final(s,'old finalize',3);partial(s,'new',4);final(s,'fresh',4);await s.pending;
  s.close();partial(s,'closed',4);final(s,'closed',4);assert.deepEqual(calls,['fresh']);
});
test('focus loss or new hold aborts pending chat and suppresses late admission log, never replays',async()=>{
  for(const invalidate of [s=>focus(s,false),s=>start(s,2),s=>s.close()]) {
    let resolve;const calls=[];const {s,logs}=harness({chat:(text,signal)=>{calls.push({text,signal});return new Promise(r=>resolve=r);}});
    focus(s);start(s);final(s,'one');const pending=s.pending;invalidate(s);
    assert.equal(calls[0].signal.aborted,true);resolve({accepted:true,text:'one'});await pending;
    assert.equal(calls.length,1);assert.ok(!logs.some(([text])=>text.startsWith('You:')));
  }
});
test('cloud WAV fallback still uses /api/voice/stt once, not /api/chat',async t=>{
  const paths=[];const origin=await server(t,async(req,res)=>{
    if(req.url==='/api/voice/hud'){req.resume();res.end('{}');return;}
    paths.push(req.url);const chunks=[];for await(const chunk of req)chunks.push(chunk);
    if(req.url==='/api/voice/prewarm'){assert.deepEqual(JSON.parse(Buffer.concat(chunks)),{});res.end(JSON.stringify({accepted:true}));return;}
    assert.equal(req.headers['content-type'],'audio/wav');assert.equal(Buffer.concat(chunks).toString('ascii',0,4),'RIFF');
    res.end(JSON.stringify({accepted:true,text:'cloud result'}));
  });
  const {s}=harness(new DeckClient({origin}));t.after(()=>s.close());const wav=Buffer.alloc(76);wav.write('RIFF');wav.write('WAVE',8);
  focus(s);start(s);s.device({type:'audio',id:1,audio:wav.toString('base64')});await s.pending;
  assert.deepEqual(paths,['/api/voice/prewarm','/api/voice/stt']);
});
test('chat validates text and bounded admission acknowledgement; no retry or cloud replay on failure',async t=>{
  let calls=0;const origin=await server(t,(_req,res)=>{calls++;res.writeHead(307,{location:'/unexpected'});res.end();});
  const client=new DeckClient({origin});await assert.rejects(client.chat('hi'));assert.equal(calls,1);
  await assert.rejects(client.chat('hi',AbortSignal.abort()));assert.equal(calls,1);
  for(const text of ['',null,'   ','x'.repeat(4097),'\u0001'.repeat(3000)])await assert.rejects(client.chat(text));
  assert.equal(calls,1);
  for(const response of [{accepted:false},{error:'no'},{},'oversized']) {
    let count=0;const {s,logs}=harness(new DeckClient({transport:async url=>{if(url.endsWith('/api/voice/hud'))return Response.json({});count++;return response==='oversized'?new Response('x'.repeat(16385)):Response.json(response);}}));
    focus(s);start(s);final(s,'hi');await s.pending;final(s,'hi');
    assert.equal(count,2,'one prewarm and one chat, no retry');assert.ok(logs.at(-1)[0].includes('do not replay'));
  }
});
test('partial text is bounded and terminal-safe; invalid final consumes gesture without send',()=>{
  const {s,logs}=harness();focus(s);start(s);partial(s,'a\nb\u001b\u0000');
  assert.equal(logs.at(-1)[0],'Listening: "a b"');const count=logs.length;
  for(const text of [null,'',' ','x'.repeat(4097)])partial(s,text);assert.equal(logs.length,count);
  final(s,'');final(s,'cannot revive');assert.equal(s.pending,undefined);
});
test('terminal Listening output replaces one line and clears it on final/cancel; redirected output has no escapes',()=>{
  for(const isTTY of [true,false]) {
    const chunks=[];const log=terminalLog({isTTY,write:text=>chunks.push(text)});
    log('Listening: "build"',{partial:true});log('Listening: "build a tower"',{partial:true});log('Turn discarded.');
    assert.equal(chunks.join(''),isTTY?'\r\u001b[2KListening: "build"\r\u001b[2KListening: "build a tower"\r\u001b[2KTurn discarded.\n':'Listening: "build"\nListening: "build a tower"\nTurn discarded.\n');
  }
});
test('partials never unmute replies during recording or while chat admission is pending',async()=>{
  let resolve;const spoken=[];const {s}=harness({chat:()=>new Promise(r=>resolve=r),speak:async id=>{spoken.push(id);return Buffer.from('mp3');}},{tts:true});
  s.event('snapshot',{chat:[]});focus(s);start(s);partial(s,'hello');
  const reply=id=>s.event('chat.message',{data:{id,role:'assistant',text:'reply'}});
  reply('during-hold');final(s,'hello');reply('during-admission');resolve({accepted:true});await s.pending;
  assert.deepEqual(spoken,[]);
});
