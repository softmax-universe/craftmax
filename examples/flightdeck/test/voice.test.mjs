import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';
import {configuredVoice} from '../voice.mjs';
import {providerSTT} from '../../../connector/voice/sidecar.mjs';
import {providerTTS} from '../../../connector/voice/tts.mjs';
import {companionReplyGuide} from '../../../connector/capability-catalog.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function serve(t,voice={},chat=()=>({accepted:true})) {
  const store=new Sidecar();store.pinThread('shared-thread');
  store.emit('chat.message',{thread:'shared-thread',id:'reply',role:'cogent',text:'Hello, owner.'});
  let handler;const server=createServer((req,res)=>handler(req,res));
  await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{html:'<script></script>',origin,voice,chat});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  return {origin,store,post:(path,body,headers={})=>fetch(origin+'/api/voice/'+path,{method:'POST',
    headers:{'content-type':path==='stt'?'audio/webm;codecs=opus':'application/json',...headers},body})};
}
test('STT reuses server multipart transport and admits transcript through the pinned chat control',async t=>{
  const calls=[],requests=[];
  const transcribe=providerSTT({key:'server-only-key',transport:async(url,p)=>{
    requests.push({url,p});return Response.json({text:'  Follow me  '});
  }});
  const s=await serve(t,{transcribe},(...args)=>controls.chat(...args));
  const relay={ready:true,thread:'shared-thread',request:(method,params)=>{calls.push({method,params});return Promise.resolve({});}};
  const queries=[];
  const controls=deckControls({sidecar:s.store,relay,body:'h_pinned',owner:'p_pinned',bridge:{ready:true,bodies:new Map([['h_pinned',{owner:{player:'p_pinned'}}]])},
    connector:{routes:new Map([['h_pinned',{server:'paper'}]]),act:async(...args)=>{
      queries.push(args);return {source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}};
    }}});
  const r=await s.post('stt',Buffer.from('mock webm bytes'));
  assert.equal(r.status,200);const receipt=await r.json();assert.equal(receipt.text,'Follow me');assert.equal(receipt.accepted,true);assert.equal(receipt.thread,'shared-thread');
  assert.deepEqual(queries,[['mc.query','h_pinned',{what:'owner'},{deadline_s:10}]]);
  assert.deepEqual(calls,[{method:'chat.send',params:{text:'Follow me',context:{body:'h_pinned',owner:'p_pinned',server:'paper',owner_snapshot:null,reply_guidance:companionReplyGuide,source:'voice'}}}]);
  const {url,p}=requests[0];assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');assert.equal(p.headers.Authorization,'Bearer server-only-key');assert.equal(p.redirect,'error');
  assert.equal(p.body.get('file').name,'turn.webm');assert.equal(p.body.get('file').type,'audio/webm');assert.equal(p.body.get('model'),'gpt-4o-mini-transcribe');assert.ok(p.signal instanceof AbortSignal);
  assert.doesNotMatch(JSON.stringify(await fetch(s.origin+'/api/overview').then(r=>r.json())),/server-only-key/);
});
test('native WAV reaches multipart STT with the correct MIME and filename under existing bounds',async t=>{
  const uploads=[];const transcribe=providerSTT({key:'server-only',transport:async(_url,p)=>{uploads.push(p.body.get('file'));return Response.json({text:'Hello Pip'});}});
  const s=await serve(t,{transcribe});
  assert.equal((await s.post('stt',Buffer.from('mock wav'),{'content-type':'audio/wav',origin:s.origin})).status,200);
  assert.equal(uploads[0].name,'turn.wav');assert.equal(uploads[0].type,'audio/wav');
  assert.equal((await s.post('stt',Buffer.alloc(24_000_001),{'content-type':'audio/wav'})).status,400);
  assert.equal((await s.post('stt','bad',{'content-type':'audio/mp3'})).status,400);assert.equal(uploads.length,1);
});
test('120 s push-to-talk WAV (48 kHz stereo, >11 MB) is accepted and forwarded intact to STT',async t=>{
  const sizes=[];const transcribe=providerSTT({key:'server-only',silenceRms:0,transport:async(_url,p)=>{sizes.push(p.body.get('file').size);return Response.json({text:'Long speech'});}});
  const s=await serve(t,{transcribe});
  const header=Buffer.alloc(44);header.write('RIFF');header.write('WAVE',8);
  const long=Buffer.concat([header,Buffer.alloc(120*48000*2*2,1)]);
  assert.ok(long.length>11_000_000);
  assert.equal((await s.post('stt',long,{'content-type':'audio/wav',origin:s.origin})).status,200);
  assert.deepEqual(sizes,[long.length]);
});
test('TTS uses server-retained cogent reply ID, returns bounded MP3 and never reads caller text',async t=>{
  const requests=[];
  const speak=providerTTS({key:'tts-private',transport:async(url,p)=>{requests.push({url,p});return new Response(Buffer.from('mock MP3'));}});
  const s=await serve(t,{speak});
  const r=await s.post('tts',JSON.stringify({id:'reply',text:'attacker text',key:'browser key',voice:'attacker'}));
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'audio/mpeg');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(await r.text(),'mock MP3');
  const {p}=requests[0];assert.equal(p.headers.Authorization,'Bearer tts-private');assert.deepEqual(JSON.parse(p.body),{model:'gpt-4o-mini-tts',voice:'alloy',speed:1.25,input:'Hello, owner.',response_format:'mp3',instructions:'Speak briskly, naturally, and concisely.'});
  s.store.emit('chat.message',{thread:'shared-thread',id:'user',role:'user',text:'private input'});
  s.store.emit('chat.thought',{id:'thought',thread:s.store.thread,role:'thought',text:'Checking ground'});
  for(const body of [{text:'arbitrary'},{id:'user'},{id:'unknown'},{id:'thought'}])assert.equal((await s.post('tts',JSON.stringify(body))).status,400);
  assert.equal(requests.length,1);
});
test('TTS retries one transient failure before emitting sidecar.error, for MP3 and PCM',async t=>{
  for (const format of ['mp3','pcm']) for (const fault of [Object.assign(Error('upstream'),{status:503}),new TypeError('fetch failed')]) {
    const calls=[];
    const s=await serve(t,{speak:async(text,options)=>{
      calls.push({text,...options});
      if(calls.length===1)throw fault;
      return format==='pcm'?new Response('audio').body:Buffer.from('audio');
    }});
    const r=await s.post('tts',JSON.stringify({id:'reply',format}));
    assert.equal(r.status,200);assert.equal(await r.text(),'audio');assert.equal(calls.length,2);
    assert.equal(calls[0].text,'Hello, owner.');assert.equal(calls[1].text,calls[0].text);
    assert.equal(calls[1].signal,calls[0].signal);assert.equal(calls[1].format,format);
    assert.ok(!s.store.view.recent_events.some(e=>e.type==='sidecar.error'));
  }
});
test('TTS exhaustion is bounded; auth, invalid audio, cancellation and exhausted provider retries are not replayed',async t=>{
  for (const [error,expected] of [[Object.assign(Error('private'),{status:502}),2],
    [Object.assign(Error('private'),{status:401}),1],[Error('private'),1],
    [Object.assign(Error('private'),{status:503,attempts:3}),1]]) {
    let calls=0;const s=await serve(t,{speak:async()=>{calls++;throw error;}});
    const r=await s.post('tts',JSON.stringify({id:'reply'}));
    assert.equal(r.status,400);assert.equal(calls,expected);assert.doesNotMatch(await r.text(),/private/);
  }
  let calls=0;const s=await serve(t,{speak:async()=>{calls++;return Buffer.alloc(0);}});
  assert.equal((await s.post('tts',JSON.stringify({id:'reply'}))).status,400);assert.equal(calls,1);
  let abortedCalls=0;const aborted=await serve(t,{timeoutMs:5,speak:async(_text,{signal})=>{
    abortedCalls++;await new Promise(r=>signal.addEventListener('abort',r,{once:true}));throw new TypeError('fetch failed');
  }});
  assert.equal((await aborted.post('tts',JSON.stringify({id:'reply'}))).status,400);assert.equal(abortedCalls,1);
});

test('voice endpoints preserve Host/Origin/method/content-type and request bounds before provider work',async t=>{
  let calls=0;const s=await serve(t,{transcribe:async()=>{calls++;return 'hello';},speak:async()=>{calls++;return Buffer.from('mp3');}});
  for(const path of ['stt','tts']) {
    assert.equal((await s.post(path,'{}',{origin:'https://foreign.example'})).status,400);
    const code=await new Promise(resolve=>{
      const r=request(s.origin+'/api/voice/'+path,{method:'POST',headers:{host:'evil.example','content-type':'application/json'}},res=>{res.resume();resolve(res.statusCode);});r.end('{}');
    });assert.equal(code,400);
    assert.equal((await fetch(s.origin+'/api/voice/'+path)).status,400);
    assert.equal((await s.post(path,'bad',{'content-type':'text/plain'})).status,400);
  }
  assert.equal((await s.post('stt',Buffer.alloc(24_000_001))).status,400);
  assert.equal((await s.post('stt',Buffer.alloc(0))).status,400);
  assert.equal((await s.post('tts','{')).status,400);
  assert.equal((await s.post('tts','x'.repeat(4097))).status,400);
  assert.equal(calls,0);
});
test('voice unconfigured is optional; provider errors do not expose secrets; invalid STT never sends chat',async t=>{
  assert.deepEqual(configuredVoice({}),{});
  assert.throws(()=>configuredVoice({OPENAI_API_KEY:'key',VOICE_STT_ENDPOINT:'http://insecure'}),/HTTPS/);
  assert.throws(()=>providerTTS({key:'key',endpoint:'http://insecure'}),/HTTPS/);
  const off=await serve(t);assert.equal((await off.post('stt','audio')).status,503);assert.equal((await off.post('tts','{}')).status,503);
  let output='';let chat=0;
  const s=await serve(t,{transcribe:async()=>{if(output==='error')throw Error('unique-private-provider-key');return output;},speak:async()=>{throw Error('unique-private-provider-key');}},()=>{chat++;});
  for(output of ['',null,{},'x'.repeat(4097),'error']) {
    const r=await s.post('stt','audio');assert.equal(r.status,400);assert.doesNotMatch(await r.text(),/unique-private-provider-key/);
  }
  assert.equal(chat,0);const r=await s.post('tts','{"id":"reply"}');assert.equal(r.status,400);
  assert.doesNotMatch(await r.text(),/unique-private-provider-key/);assert.doesNotMatch(JSON.stringify(s.store.snapshot()),/unique-private-provider-key/);
});
test('STT busy bound, disconnect and provider deadline fence late chat; refusal is not admission',async t=>{
  let chat=0;const pending=deferred(),entered=deferred();
  const s=await serve(t,{transcribe:async()=>{entered.resolve();return pending.promise;},timeoutMs:20},()=>{chat++;return {accepted:true};});
  const first=s.post('stt','audio');await entered.promise;
  assert.equal((await s.post('stt','audio')).status,429);
  await new Promise(r=>setTimeout(r,30));pending.resolve('late');assert.equal((await first).status,400);assert.equal(chat,0);
  const late=deferred(),started=deferred(),aborted=deferred();
  const disconnected=await serve(t,{transcribe:async(_audio,{signal})=>{signal.addEventListener('abort',()=>aborted.resolve());started.resolve();return late.promise;}},()=>{chat++;});
  const controller=new AbortController();const request=fetch(disconnected.origin+'/api/voice/stt',{method:'POST',headers:{'content-type':'audio/webm'},body:'audio',signal:controller.signal}).catch(()=>{});
  await started.promise;controller.abort();await aborted.promise;late.resolve('no stale admission');await request;
  const refused=await serve(t,{transcribe:async()=> 'hello'},()=>{throw Error('Pinned helper/owner is not live');});
  const r=await refused.post('stt','audio');assert.equal(r.status,400);assert.equal(chat,0);assert.match(await r.text(),/not live/);
});
test('provider transports reject upstream failure, oversized output and empty MP3 offline',async()=>{
  const signal=AbortSignal.timeout(1000);
  for(const provider of [providerSTT,providerTTS]) {
    const fail=provider({key:'server',transport:async()=>new Response('private error',{status:401})});
    await assert.rejects(fail(Buffer.from('audio'),{signal}),/failed/);
  }
  const hugeSTT=providerSTT({key:'server',transport:async()=>new Response('x'.repeat(8193))});
  await assert.rejects(hugeSTT(Buffer.from('audio'),{signal}),/response limit/);
  const hugeTTS=providerTTS({key:'server',transport:async()=>new Response(Buffer.alloc(2_000_001))});
  await assert.rejects(hugeTTS('text',{signal}),/response limit/);
  const empty=providerTTS({key:'server',transport:async()=>new Response('')});await assert.rejects(empty('text',{signal}),/Empty/);
});
function wav(samples,amplitude) {
  const data=Buffer.alloc(samples*2);for(let i=0;i<samples;i++)data.writeInt16LE(Math.round(amplitude*(i%2?1:-1)*32767),i*2);
  const h=Buffer.alloc(44);h.write('RIFF',0);h.writeUInt32LE(36+data.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);
  h.writeUInt32LE(16000,24);h.writeUInt32LE(32000,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(data.length,40);
  return Buffer.concat([h,data]);
}
test('STT sends a language hint (default en, explicit override, or disabled)',async()=>{
  const forms=[];const transport=async(_u,p)=>{forms.push(p.body);return Response.json({text:'hi'});};
  const loud=wav(1600,0.2),signal=AbortSignal.timeout(1000),opts={signal,contentType:'audio/wav'};
  await providerSTT({key:'k',transport})(loud,opts);
  await providerSTT({key:'k',language:'ko',transport})(loud,opts);
  await providerSTT({key:'k',language:'',transport})(loud,opts);
  assert.deepEqual(forms.map(f=>f.get('language')),['en','ko',null]);
  assert.equal(forms[0].get('prompt'),'Pip, Dot.');
  assert.equal(typeof configuredVoice({OPENAI_API_KEY:'k',VOICE_STT_LANGUAGE:'es'}).transcribe,'function');
});
test('near-silent WAV returns empty without calling the STT provider; speech still transcribes',async()=>{
  let calls=0;const transcribe=providerSTT({key:'k',transport:async()=>{calls++;return Response.json({text:'안녕하세요'});}});
  const signal=AbortSignal.timeout(1000),opts={signal,contentType:'audio/wav'};
  assert.equal(await transcribe(wav(1600,0),opts),'');
  assert.equal(await transcribe(wav(1600,0.0005),opts),'');
  assert.equal(calls,0);
  assert.equal(await transcribe(wav(1600,0.2),opts),'안녕하세요');assert.equal(calls,1);
  const off=providerSTT({key:'k',silenceRms:0,transport:async()=>{calls++;return Response.json({text:'x'});}});
  assert.equal(await off(wav(1600,0),opts),'x');assert.equal(calls,2);
});
test('silent PTT capture is rejected as an empty transcript and never admitted to chat',async t=>{
  let calls=0,admitted=0;const transcribe=providerSTT({key:'k',transport:async()=>{calls++;return Response.json({text:'안녕하세요'});}});
  const s=await serve(t,{transcribe},()=>{admitted++;return {accepted:true};});
  const r=await s.post('stt',wav(1600,0),{'content-type':'audio/wav'});
  assert.equal(r.status,400);assert.match((await r.json()).error,/empty transcript/i);assert.equal(calls,0);assert.equal(admitted,0);
});
test('browser STT admission refuses empty/prompt ChatGPT hallucinations without a cleaner',async t=>{
  const calls=[];let text='ChatGPT,';
  const s=await serve(t,{transcribe:async()=>text},value=>{calls.push(value);return {};});
  assert.equal((await s.post('stt',Buffer.from('audio'))).status,400);assert.equal(calls.length,0);
  text='ChatGPT, Minecraft voice command to a helper. Goal: follow me.';
  assert.equal((await s.post('stt',Buffer.from('audio'))).status,400);assert.equal(calls.length,0);
  text='ChatGPT, come here';assert.equal((await s.post('stt',Buffer.from('audio'))).status,200);assert.deepEqual(calls,[text]);
});
