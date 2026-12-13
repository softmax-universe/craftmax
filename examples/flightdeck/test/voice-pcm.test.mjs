import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {voiceRoutes,configuredVoice} from '../voice.mjs';
import {providerSTT} from '../../../connector/voice/sidecar.mjs';
import {providerTTS} from '../../../connector/voice/tts.mjs';

const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function upstream() {
  let controller;const cancelled=deferred();
  const stream=new ReadableStream({start(c){controller=c;},cancel(reason){cancelled.resolve(reason);}});
  return {stream,controller,cancelled};
}
async function serve(t,speak,timeoutMs=1000) {
  const sidecar={thread:'thread',view:{chat:[{id:'reply',thread:'thread',role:'assistant',text:'Hello.'}]}};
  const route=voiceRoutes({sidecar,speak,timeoutMs});const errors=[];
  const server=createServer((req,res)=>{
    const json=(status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
    route(req,res,json).catch(error=>{errors.push(error.message);if(!res.destroyed) {
      if(!res.headersSent)json(400,{error:error.message});else res.destroy();
    }});
  });
  await once(server.listen(0,'127.0.0.1'),'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return {errors,post:(body={id:'reply',format:'pcm'})=>fetch(`http://127.0.0.1:${server.address().port}/api/voice/tts`,{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(1000),
  })};
}
const options={timeout:1500};

test('host TTS speed defaults, clamps finite values and rejects malformed configuration',options,async()=>{
  const saved=globalThis.fetch;
  try {
    for(const [speed,expected] of [[undefined,1.25],['1.5',1.5],['0.1',0.5],['3',2],['0.5',0.5],['2.0',2]]) {
      for(const model of ['gpt-4o-mini-tts','tts-1']) {
        globalThis.fetch=async(_url,p)=>{
          const body=JSON.parse(p.body);assert.equal(body.speed,expected);
          assert.equal(body.instructions,model==='gpt-4o-mini-tts'?'Speak briskly, naturally, and concisely.':undefined);
          return new Response('audio');
        };
        const {speak}=configuredVoice({OPENAI_API_KEY:'private',VOICE_TTS_SPEED:speed,VOICE_TTS_MODEL:model});
        await speak('Hello',{signal:AbortSignal.timeout(1000)});
      }
    }
    for(const speed of ['', ' ', 'NaN','Infinity','fast',NaN,Infinity,null,true,{}])
      assert.throws(()=>providerTTS({key:'private',speed}),/Finite TTS speed/);
  } finally {globalThis.fetch=saved;}
});

test('PCM first HTTP chunk precedes upstream completion; MP3 defaults are unchanged',options,async t=>{
  const source=upstream(),requests=[];
  const speak=providerTTS({key:'private',transport:async(_url,p)=>{
    requests.push(JSON.parse(p.body));return new Response(source.stream);
  }});
  const s=await serve(t,speak);
  source.controller.enqueue(Uint8Array.of(1,2));
  const response=await s.post();assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'audio/pcm;rate=24000;channels=1;format=s16le');
  assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('content-length'),null);
  const reader=response.body.getReader();
  assert.deepEqual([...((await reader.read()).value)],[1,2]); // upstream is still open
  source.controller.enqueue(Uint8Array.of(3,4));source.controller.close();
  assert.deepEqual([...((await reader.read()).value)],[3,4]);assert.equal((await reader.read()).done,true);
  assert.deepEqual(requests,[{model:'gpt-4o-mini-tts',voice:'alloy',speed:1.25,input:'Hello.',response_format:'pcm',instructions:'Speak briskly, naturally, and concisely.'}]);

  const mp3=providerTTS({key:'private',transport:async(_url,p)=>{
    assert.equal(JSON.parse(p.body).response_format,'mp3');return new Response('mp3');
  }});
  const legacy=await serve(t,mp3);
  for(const body of [{id:'reply'},{id:'reply',format:'mp3'}]) {
    const r=await legacy.post(body);assert.equal(r.headers.get('content-type'),'audio/mpeg');
    assert.equal(r.headers.get('content-length'),'3');assert.equal(await r.text(),'mp3');
  }
});

test('PCM provider enforces exact 2 MB boundary, cancels excess and rejects empty output',options,async()=>{
  for(const size of [2_000_000,2_000_001,0]) {
    const source=upstream();source.controller.enqueue(new Uint8Array(size));
    if(size<=2_000_000)source.controller.close();
    const speak=providerTTS({key:'private',transport:async()=>new Response(source.stream)});
    const pcm=await speak('Hello',{signal:AbortSignal.timeout(1000),format:'pcm'});
    const result=new Response(pcm).arrayBuffer();
    if(size===2_000_000)assert.equal((await result).byteLength,size);
    else {await assert.rejects(result,size?/response limit/:/Empty/);if(size)await source.cancelled.promise;}
  }
});

test('route independently caps injected PCM providers and terminates partial audio without JSON',options,async t=>{
  const source=upstream();const s=await serve(t,async()=>source.stream);
  source.controller.enqueue(Uint8Array.of(1,2));
  const r=await s.post(),reader=r.body.getReader();assert.deepEqual([...((await reader.read()).value)],[1,2]);
  // The entire over-limit chunk is rejected before reaching the client.
  source.controller.enqueue(new Uint8Array(2_000_000));
  await assert.rejects(reader.read());await source.cancelled.promise;
  assert.ok(s.errors.every(e=>e==='TTS failed; check server configuration'));
});

test('client disconnect cancels pending PCM reads and aborts the provider signal',options,async t=>{
  const source=upstream(),aborted=deferred();let signal;
  const speak=providerTTS({key:'private',transport:async(_url,p)=>{
    signal=p.signal;signal.addEventListener('abort',()=>aborted.resolve(),{once:true});return new Response(source.stream);
  }});
  const s=await serve(t,speak);source.controller.enqueue(Uint8Array.of(1,2));
  const r=await s.post(),reader=r.body.getReader();await reader.read();
  await reader.cancel();await aborted.promise;await source.cancelled.promise;assert.equal(signal.aborted,true);
});

test('deadline cancels a stalled PCM stream and stream errors stay private',options,async t=>{
  for(const fail of ['timeout','upstream']) {
    const source=upstream();let signal;
    const speak=providerTTS({key:'private',transport:async(_url,p)=>{signal=p.signal;return new Response(source.stream);}});
    const s=await serve(t,speak,fail==='timeout'?200:1000);source.controller.enqueue(Uint8Array.of(1,2));
    const r=await s.post(),reader=r.body.getReader();await reader.read();
    if(fail==='upstream')source.controller.error(Error('private-provider-secret'));
    await assert.rejects(reader.read());
    if(fail==='timeout'){await source.cancelled.promise;assert.equal(signal.aborted,true);}
    assert.doesNotMatch(s.errors.join(' '),/private-provider-secret/);
  }
});

test('invalid formats and unretained IDs reject before provider work',options,async t=>{
  let calls=0;const s=await serve(t,async()=>{calls++;return new ReadableStream();});
  for(const body of [{id:'reply',format:'wav'},{id:'unknown',format:'pcm'},{text:'untrusted',format:'pcm'}]) {
    assert.equal((await s.post(body)).status,400);
  }
  assert.equal(calls,0);
  const speak=providerTTS({key:'private',transport:async()=>{calls++;}});
  await assert.rejects(speak('Hello',{format:'wav'}),/Unsupported/);assert.equal(calls,0);
});

test('cloud STT defaults to mini-transcribe and host model override remains supported',options,async()=>{
  for(const model of [undefined,'host-stt-model']) {
    const transcribe=providerSTT({key:'private',model,transport:async(_url,p)=>{
      assert.equal(p.body.get('model'),model??'gpt-4o-mini-transcribe');return Response.json({text:'Hello'});
    }});
    assert.equal(await transcribe(Buffer.from('audio'),{signal:AbortSignal.timeout(1000)}),'Hello');
  }
  // Exercise the environment wiring with a stubbed fetch, not just factory options.
  const saved=globalThis.fetch;
  try {
    globalThis.fetch=async(_url,p)=>{assert.equal(p.body.get('model'),'configured-model');return Response.json({text:'Hello'});};
    const {transcribe}=configuredVoice({OPENAI_API_KEY:'private',VOICE_STT_MODEL:'configured-model',VOICE_STT_REALTIME_MODEL:'gpt-4o-mini-transcribe'});
    assert.equal(await transcribe(Buffer.from('audio'),{signal:AbortSignal.timeout(1000)}),'Hello');
  } finally {globalThis.fetch=saved;}
});
