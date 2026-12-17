import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {capturePCM} from '../capture.mjs';
import {pcmVoiceRoute} from '../test-support/voice-pcm.mjs';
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
test('DeckClient.capture falls back once to /api/voice/stt WAV on 404 /api/voice/pcm across races and abort, never on 403/500',async t=>{
  const {DeckClient}=await import('../client.mjs');
  for(const mode of ['404-after-append','404-after-finish','404-cancel-mid-stt','403','500']){
    const requests=[];let wav, holdStt;
    const srv=createServer(async(req,res)=>{
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      requests.push({url:req.url,type:req.headers['content-type'],turn:req.headers['x-craftmax-voice-turn']});
      if(req.url==='/api/voice/pcm'){
        const code=mode.startsWith('404')?404:Number(mode);
        res.writeHead(code);res.end();return;
      }
      wav=Buffer.concat(chunks);
      if(mode==='404-cancel-mid-stt'){holdStt=res;return;}
      res.setHeader('content-type','application/json');res.end(JSON.stringify({accepted:true,text:'via stt'}));
    });
    srv.listen(0,'127.0.0.1');await once(srv,'listening');t.after(()=>{holdStt?.destroy();srv.closeAllConnections();srv.close();});
    const client=new DeckClient({origin:`http://127.0.0.1:${srv.address().port}`});
    const cap=client.capture({signal:new AbortController().signal,turn:'t-404',onPartial(){}});
    if(mode==='404-after-append')await new Promise(r=>setTimeout(r,20));
    const frame=Buffer.alloc(2400,5);
    cap.append(frame.toString('base64'));
    if(mode==='404-after-append'||mode==='404-after-finish'){
      const result=await cap.finish({t_ptt_press:10,t_ptt_release:20});
      assert.equal(result.text,'via stt');
      assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),24000);assert.equal(wav.length,2444);
      assert.deepEqual(wav.subarray(44),frame);
      assert.deepEqual(requests,[{url:'/api/voice/pcm',type:'application/x-ndjson',turn:'t-404'},{url:'/api/voice/stt',type:'audio/wav',turn:'t-404'}]);
    }else if(mode==='404-cancel-mid-stt'){
      const pending=cap.finish({t_ptt_press:10,t_ptt_release:20});
      for(let i=0;i<50 && requests.length<2;i++)await new Promise(r=>setTimeout(r,10));
      assert.equal(requests.length,2);
      cap.cancel();
      await assert.rejects(pending,/Cancelled/);
    }else{
      await assert.rejects(cap.finish({t_ptt_press:10,t_ptt_release:20}),/PCM unavailable/);
      assert.deepEqual(requests.map(r=>r.url),['/api/voice/pcm']);
    }
  }
});
test('repeated server stream error lines over keep-alive HTTP reject without uncaught socket errors',async t=>{
  const srv=createServer(async(req,res)=>{
    for await(const _ of req){}
    res.writeHead(200,{'content-type':'application/x-ndjson'});
    res.end(JSON.stringify({type:'error',error:'Empty PCM capture'})+'\n');
  });
  srv.listen(0,'127.0.0.1');await once(srv,'listening');t.after(()=>{srv.closeAllConnections();srv.close();});
  for(let i=0;i<5;i++){
    const c=capturePCM(`http://127.0.0.1:${srv.address().port}`,{turn:`err-${i}`,onPartial(){}});
    await assert.rejects(c.finish({t_ptt_press:10,t_ptt_release:20}),/Empty PCM capture/);
  }
});
test('early 404 before append buffers for STT fallback and cancel/abort on ended response avoids socket errors',async t=>{
  const {DeckClient}=await import('../client.mjs');
  let wav;
  const srv=createServer((req,res)=>{
    if(req.url==='/api/voice/pcm'){
      res.writeHead(404);res.end();return;
    }
    const chunks=[];
    req.on('data',c=>chunks.push(c));
    req.on('end',()=>{
      wav=Buffer.concat(chunks);
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify({accepted:true,text:'early 404 ok'}));
    });
  });
  srv.listen(0,'127.0.0.1');await once(srv,'listening');t.after(()=>{srv.closeAllConnections();srv.close();});
  const client=new DeckClient({origin:`http://127.0.0.1:${srv.address().port}`});
  const cap=client.capture({signal:new AbortController().signal,turn:'t-early-404',onPartial(){}});
  await new Promise(r=>setTimeout(r,20));
  const frame=Buffer.alloc(2400,9);
  cap.append(frame.toString('base64'));
  assert.equal((await cap.finish({t_ptt_press:10,t_ptt_release:20})).text,'early 404 ok');
  assert.deepEqual(wav.subarray(44),frame);

  const partialSrv=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'application/x-ndjson'});
    res.end(JSON.stringify({type:'partial',text:'hi'})+'\n');
  });
  partialSrv.listen(0,'127.0.0.1');await once(partialSrv,'listening');t.after(()=>{partialSrv.closeAllConnections();partialSrv.close();});
  for(const mode of ['cancel','abort']){
    const ac=new AbortController();
    let cap2;
    cap2=capturePCM(`http://127.0.0.1:${partialSrv.address().port}`,{
      signal:ac.signal,turn:`t-${mode}`,
      onPartial(){if(mode==='cancel')cap2.cancel();else ac.abort();},
    });
    await new Promise(r=>setTimeout(r,20));
    await assert.rejects(cap2.finish({t_ptt_press:10,t_ptt_release:20}));
  }
});