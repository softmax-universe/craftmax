import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {DeckClient,deckOrigin} from '../client.mjs';
export function wav(){const b=Buffer.alloc(76);b.write('RIFF');b.write('WAVE',8);return b;}
const pcmType='audio/pcm;rate=24000;channels=1;format=s16le';
async function collect(chunks){const parts=[];for await(const chunk of chunks)parts.push(chunk);return Buffer.concat(parts);}
async function server(t,handler){const s=createServer(handler);await once(s.listen(0,'127.0.0.1'),'listening');t.after(()=>{s.closeAllConnections();s.close();});return `http://127.0.0.1:${s.address().port}`;}
test('exact loopback configuration refuses remote URLs, credentials, paths and schemes',()=>{
  for(const o of ['https://localhost:25800','http://example.com','http://127.0.0.1:25800/','http://u:p@localhost','http://localhost/a','http://localhost#x'])assert.throws(()=>deckOrigin(o));
  for(const o of ['http://127.0.0.1:25800','http://localhost:25800','http://[::1]:25800'])assert.equal(deckOrigin(o),o);
});
test('prewarm sends only empty JSON to exact loopback Origin with no redirects/retry',async t=>{
  let count=0;
  const origin=await server(t,async(req,res)=>{
    count++;assert.equal(req.url,'/api/voice/prewarm');assert.equal(req.method,'POST');
    assert.equal(req.headers.origin,origin);assert.equal(req.headers['content-type'],'application/json');
    let body='';for await(const part of req)body+=part;assert.equal(body,'{}');
    res.writeHead(202,{'content-type':'application/json'});res.end('{"accepted":true}');
  });
  assert.deepEqual(await new DeckClient({origin}).prewarm(),{accepted:true});assert.equal(count,1);
});
test('real HTTP sends raw WAV with exact Origin and TTS uses retained ID only',async t=>{
  const calls=[];const origin=await server(t,async(req,res)=>{const parts=[];for await(const p of req)parts.push(p);calls.push({url:req.url,headers:req.headers,body:Buffer.concat(parts)});
    if(req.url.endsWith('stt'))res.setHeader('content-type','application/json'),res.end(JSON.stringify({text:'Follow me',accepted:true}));
    else res.setHeader('content-type',pcmType),res.end(Buffer.from([0,0,255,127]));});
  const client=new DeckClient({origin});assert.equal((await client.transcribe(wav())).accepted,true);assert.deepEqual(await collect(await client.speak('reply-1')),Buffer.from([0,0,255,127]));
  assert.equal(calls[0].headers.origin,origin);assert.equal(calls[0].headers['content-type'],'audio/wav');assert.deepEqual(calls[0].body,wav());
  assert.equal(calls[1].headers.origin,origin);assert.deepEqual(JSON.parse(calls[1].body),{id:'reply-1',format:'pcm'});
});
test('no retry after failure, refusal, abort or redirect; no redirect delivery',async t=>{
  let calls=0;const origin=await server(t,(_req,res)=>{calls++;res.writeHead(307,{location:'/unexpected'});res.end();});
  await assert.rejects(new DeckClient({origin}).transcribe(wav()));assert.equal(calls,1);
  for(const result of [{error:'failed'},{accepted:false,text:'hi'},{text:'hi'}]){
    let count=0;const client=new DeckClient({transport:async()=>{count++;return Response.json(result);}});
    await assert.rejects(client.transcribe(wav()));assert.equal(count,1);
  }
  const signal=AbortSignal.abort();await assert.rejects(new DeckClient({origin}).transcribe(wav(),signal));assert.equal(calls,1);
});
test('request and response size/type limits apply without mic access',async()=>{
  const client=new DeckClient({transport:async()=>Response.json({accepted:true,text:'ok'})});
  for(const bytes of [Buffer.alloc(0),Buffer.alloc(1_000_001),Buffer.alloc(76)])await assert.rejects(client.transcribe(bytes),/WAV/);
  await assert.rejects(new DeckClient({transport:async()=>new Response('x'.repeat(16385))}).transcribe(wav()),/too large/);
  await assert.rejects(new DeckClient({transport:async()=>new Response('x',{headers:{'content-type':'text/plain'}})}).speak('id'),/PCM/);
  await assert.rejects(collect(await new DeckClient({transport:async()=>new Response(Buffer.alloc(2_000_001),{headers:{'content-type':pcmType}})}).speak('id')),/too large/);
});
test('stream handles split frames; snapshot is distinct from new reply; disconnect never reconnects',async t=>{
  let count=0;const origin=await server(t,(_req,res)=>{count++;res.setHeader('content-type','text/event-stream');res.write('event: snap');res.write('shot\ndata: {"chat":[]}\n\n');res.end('event: chat.message\ndata: {"data":{"id":"new"}}\n\n');});
  const events=[];await assert.rejects(new DeckClient({origin}).stream((...e)=>events.push(e),new AbortController().signal),/closed/);
  assert.deepEqual(events,[['snapshot',{chat:[]}],['chat.message',{data:{id:'new'}}]]);assert.equal(count,1);
});
