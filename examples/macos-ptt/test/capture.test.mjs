import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {capturePCM} from '../capture.mjs';
import {pcmVoiceRoute} from '../../aide-command-deck/voice-pcm.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
async function fixture(t,options={}){
  const calls=[],partials=[];let appended=0;
  const sidecar={thread:'a'};
  const route=pcmVoiceRoute({sidecar,chat:async text=>{calls.push(text);return {accepted:true};},
    streamTranscribe:({onPartial})=>({append:async()=>{appended++;onPartial('hello');},finish:async()=> 'hello',close(){}}),...options});
  const server=createServer((req,res)=>{void route(req,res,(code,value)=>res.writeHead(code).end(JSON.stringify(value))).catch(()=>res.destroy());});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const abort=new AbortController();t.after(()=>abort.abort());
  const c=capturePCM(`http://127.0.0.1:${server.address().port}`,{turn:'turn',signal:abort.signal,onPartial:text=>partials.push(text)});
  return {c,calls,partials,sidecar,appended:()=>appended};
}
test('PCM reaches server and partials return before key-up; commit admits once without batch STT',async t=>{
  let fallback=0;const f=await fixture(t,{transcribe:async()=>{fallback++;return 'batch';}});
  f.c.append(Buffer.alloc(4800).toString('base64'));
  for(let i=0;i<100 && !f.partials.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(f.appended(),1);assert.deepEqual(f.partials,['hello']);assert.deepEqual(f.calls,[]);
  const result=await f.c.finish();assert.equal(result.text,'hello');assert.deepEqual(f.calls,['hello']);assert.equal(fallback,0);
});
test('unavailable Realtime falls back once to same-turn PCM WAV',async t=>{
  let wav;const f=await fixture(t,{streamTranscribe:()=>({append:async()=>{throw Error('offline');},close(){}}),transcribe:async b=>{wav=b;return 'fallback';}});
  f.c.append(Buffer.alloc(2400,7).toString('base64'));await f.c.finish();
  assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),24000);assert.equal(wav.length,2444);assert.deepEqual(f.calls,['fallback']);
});
test('late Realtime callbacks cannot replace batch transcript during admission',async t=>{
  let partial,release,closed=false;
  const admitting=new Promise(resolve=>{release=resolve;});
  let started;const admissionStarted=new Promise(resolve=>{started=resolve;});
  const admitted=[];
  const f=await fixture(t,{
    streamTranscribe:({onPartial})=>{partial=onPartial;return {
      append:async()=>{},finish:async()=>{throw Error('final timeout');},close(){closed=true;},
    };},
    transcribe:async()=>{partial('late during fallback');return 'batch final';},
    chat:async text=>{admitted.push(text);started();await admitting;return {accepted:true};},
  });
  f.c.append(Buffer.alloc(4800).toString('base64'));const result=f.c.finish();
  await admissionStarted;
  assert.equal(closed,true);partial('late realtime words');
  release();assert.equal((await result).text,'batch final');
  assert.deepEqual(admitted,['batch final']);assert.deepEqual(f.partials,[]);
});
test('120-second padded PCM frames count decoded bytes, not base64 padding',async t=>{
  const f=await fixture(t);const frame=Buffer.alloc(1024).toString('base64');
  for(let i=0;i<5625;i++){
    f.c.append(frame);
    // Model continuous microphone pacing without waiting two real minutes.
    if(i%50===49)await new Promise(r=>setTimeout(r,2));
  }
  assert.throws(()=>f.c.append(Buffer.alloc(2).toString('base64')),/PCM backpressure/);
  assert.equal((await f.c.finish()).text,'hello');assert.deepEqual(f.calls,['hello']);
});
test('cancel and conversation replacement never admit buffered speech',async t=>{
  const f=await fixture(t);f.c.append(Buffer.alloc(2400).toString('base64'));
  for(let i=0;i<100 && !f.partials.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(f.partials.length,1);f.sidecar.thread='b';
  await assert.rejects(f.c.finish());assert.deepEqual(f.calls,[]);await tick();
});
