import test from 'node:test';
import assert from 'node:assert/strict';
import {Writable} from 'node:stream';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {DeckClient,pcmChunks} from '../client.mjs';
import {PCMPlayer} from '../playback.mjs';
import {Session} from '../state.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const pcmType='audio/pcm;rate=24000;channels=1;format=s16le';
async function collect(chunks){const parts=[];for await(const chunk of chunks)parts.push(chunk);return Buffer.concat(parts);}
async function server(t,handler){const s=createServer(handler);await once(s.listen(0,'127.0.0.1'),'listening');t.after(()=>{s.closeAllConnections();s.close();});return `http://127.0.0.1:${s.address().port}`;}
function bridge({ack=true,ready=true,...options}={}) {
  const commands=[];let player;
  const input=new Writable({write(data,_encoding,done){
    const value=JSON.parse(data);commands.push(value);done();
    if(ready && value.type==='pcm.start')player.event({type:'pcm.ready',id:value.id});
    if(ack && value.type==='pcm.chunk')player.event({type:'pcm.ack',id:value.id,seq:value.seq});
  }});
  player=new PCMPlayer(input,options);return {player,commands,input};
}
const chunks=async function*(n=1){for(let i=0;i<n;i++)yield Buffer.alloc(4800,i);};
test('PCM split samples reassemble exactly; every forwarded frame is <=100ms; empty/odd/oversize fail',async()=>{
  const bytes=Buffer.from([0,0,255,127,0,128]);
  const stream=new ReadableStream({start(c){c.enqueue(bytes.subarray(0,1));c.enqueue(bytes.subarray(1,3));c.enqueue(bytes.subarray(3));c.close();}});
  assert.deepEqual(await collect(pcmChunks(stream)),bytes);
  const frames=[];for await(const chunk of pcmChunks(new Response(Buffer.alloc(20000)).body))frames.push(chunk);
  assert.ok(frames.every(b=>b.length<=4800 && b.length%2===0));assert.equal(Buffer.concat(frames).length,20000);
  for(const bytes of [Buffer.alloc(0),Buffer.alloc(3)])await assert.rejects(collect(pcmChunks(new Response(bytes).body)),/Empty or truncated/);
  await assert.rejects(collect(pcmChunks(new Response(Buffer.alloc(2_000_002)).body)),/too large/);
});
test('real HTTP PCM reaches native pipe before HTTP EOF; no whole-reply buffering',async t=>{
  const first=deferred(),release=deferred();let closed=false,request;
  const origin=await server(t,async(req,res)=>{
    const body=[];for await(const b of req)body.push(b);request={method:req.method,origin:req.headers.origin,body:JSON.parse(Buffer.concat(body))};
    res.setHeader('content-type',pcmType);res.write(Buffer.from([0,0,255,127]));
    await release.promise;closed=true;res.end(Buffer.from([0,128]));
  });
  t.after(()=>release.resolve());
  const {player,commands}=bridge();
  const original=player.input._write.bind(player.input);
  player.input._write=(data,encoding,done)=>{original(data,encoding,done);if(JSON.parse(data).type==='pcm.chunk')first.resolve();};
  const client=new DeckClient({origin});const audio=await client.speak('retained-id');
  const playing=player.play(audio,new AbortController().signal,7);
  await first.promise;assert.equal(closed,false);assert.deepEqual(request,{method:'POST',origin,body:{id:'retained-id',format:'pcm'}});
  assert.equal(commands[0].gate,7);release.resolve();await playing;
  assert.deepEqual(Buffer.concat(commands.filter(c=>c.type==='pcm.chunk').map(c=>Buffer.from(c.audio,'base64'))),Buffer.from([0,0,255,127,0,128]));
});
test('native played-back receipts bound queue to three frames and drain before completing',async()=>{
  const {player,commands}=bridge({ack:false});let finished=false;
  const playing=player.play(chunks(5),new AbortController().signal,0).then(()=>finished=true);
  await tick();assert.equal(commands.filter(c=>c.type==='pcm.chunk').length,3);assert.equal(finished,false);
  player.event({type:'pcm.ack',id:1,seq:1});await tick();assert.equal(commands.filter(c=>c.type==='pcm.chunk').length,4);
  player.event({type:'pcm.ack',id:1,seq:2});await tick();assert.equal(commands.filter(c=>c.type==='pcm.chunk').length,5);
  player.event({type:'pcm.ack',id:1,seq:3});await tick();assert.equal(finished,false);
  for(const seq of [4,5])player.event({type:'pcm.ack',id:1,seq});await playing;assert.equal(finished,true);
});
test('abort immediately flushes native queue; late receipts cannot revive playback or affect a newer run',async()=>{
  const {player,commands}=bridge({ack:false});const abort=new AbortController();
  const old=player.play(chunks(6),abort.signal,1);const rejected=assert.rejects(old);
  await tick();abort.abort();assert.equal(commands.at(-1).type,'pcm.stop');await rejected;
  const fresh=player.play(chunks(),new AbortController().signal,2);await tick();
  assert.equal(player.current.id,2);player.event({type:'pcm.error',id:1});player.event({type:'pcm.ack',id:1,seq:1});
  assert.equal(player.current.error,null);player.event({type:'pcm.ack',id:2,seq:1});await fresh;
  assert.equal(commands.filter(c=>c.type==='pcm.chunk' && c.id===1).length,3);
});
test('native rejection, missing receipt, malformed chunk, broken input and provider failure flush without replay',async()=>{
  for(const failure of ['reject','timeout','malformed','provider','pipe']) {
    const {player,commands,input}=bridge({ready:!['reject','timeout'].includes(failure),timeoutMs:30});
    const data=failure==='malformed'?(async function*(){yield Buffer.alloc(3);})():failure==='provider'?(async function*(){yield Buffer.alloc(2);throw Error('provider');})():chunks();
    const playing=player.play(data,new AbortController().signal,0);const rejected=assert.rejects(playing);
    if(failure==='reject')player.event({type:'pcm.error',id:1});
    if(failure==='pipe')input.emit('error',Error('pipe'));
    await rejected;assert.ok(commands.at(-1).type==='pcm.stop' || input.destroyed,'flush or close an undrainable pipe');assert.equal(player.current,null);
  }
});
test('HTTP disconnect and abort propagate through PCM consumption, cancelling the upstream body',async t=>{
  for(const mode of ['disconnect','abort']) {
    const sent=deferred(),peerClosed=deferred();let response;
    const origin=await server(t,(req,res)=>{
      response=res;res.on('close',()=>peerClosed.resolve());res.setHeader('content-type',pcmType);res.write(Buffer.alloc(2));sent.resolve();
    });
    const abort=new AbortController();const client=new DeckClient({origin});const audio=await client.speak('id',abort.signal);
    const reading=collect(audio);const rejected=assert.rejects(reading);await sent.promise;
    if(mode==='abort')abort.abort();else response.destroy();
    await rejected;await peerClosed.promise;
  }
});
test('prewarm is exact Origin POST, bounded, non-retrying, and unavailable endpoint is harmless to capture',async t=>{
  const calls=[];const origin=await server(t,(req,res)=>{calls.push({url:req.url,method:req.method,origin:req.headers.origin});res.end('{}');});
  await new DeckClient({origin}).prewarm();assert.deepEqual(calls,[{url:'/api/voice/prewarm',method:'POST',origin}]);
  for(const response of [new Response('no',{status:503}),new Response('x'.repeat(16385))]) {
    let count=0;await assert.rejects(new DeckClient({transport:async()=>{count++;return response;}}).prewarm());assert.equal(count,1);
  }
  for(const warm of [()=>Promise.reject(Error('404')),()=>{throw Error('missing');}]) {
    const sent=[];const s=new Session({client:{prewarm:warm,chat:async text=>{sent.push(text);return {accepted:true};}}});
    s.device({type:'focus',active:true});s.device({type:'start',id:1});s.device({type:'transcript',id:1,text:'hello'});await s.pending;
    assert.deepEqual(sent,['hello']);s.close();
  }
});
test('pending warm never blocks partial/final, is once per valid hold, and aborts on blur/new hold/exit',async()=>{
  const warms=[],chat=[],logs=[];const s=new Session({client:{prewarm:signal=>{warms.push(signal);return new Promise(()=>{});},chat:async text=>{chat.push(text);return {accepted:true};}},log:m=>logs.push(m)});
  const start=id=>s.device({type:'start',id});start(1);assert.equal(warms.length,0);
  s.device({type:'focus',active:true});start(2);start(2);assert.equal(warms.length,1);
  s.device({type:'partial',id:2,text:'hello'});s.device({type:'transcript',id:2,text:'hello'});await s.pending;
  assert.equal(chat.length,1);assert.ok(logs.includes('Listening: "hello"'));assert.equal(warms[0].aborted,false);
  start(3);assert.equal(warms[0].aborted,true);s.device({type:'focus',active:false});assert.equal(warms[1].aborted,true);
  s.device({type:'focus',active:true});start(4);s.close();assert.equal(warms[2].aborted,true);start(5);assert.equal(warms.length,3);
});
test('Session barge-in/blur/close abort an already-streaming player and suppress queued replies',async()=>{
  for(const invalidate of [s=>s.device({type:'start',id:1,gate:2}),s=>s.device({type:'focus',active:false,gate:2}),s=>s.close()]) {
    const {player,commands}=bridge({ack:false});const calls=[];
    const s=new Session({tts:true,client:{speak:async(id,signal)=>{calls.push({id,signal});return chunks(10);}},play:(...args)=>player.play(...args),stopPlayback:()=>player.stop()});
    s.event('snapshot',{chat:[]});s.device({type:'focus',active:true,gate:1});
    const reply=id=>s.event('chat.message',{data:{id,role:'assistant',text:'reply'}});reply('first');reply('queued');
    await tick();assert.equal(commands.filter(c=>c.type==='pcm.chunk').length,3);invalidate(s);
    assert.equal(calls[0].signal.aborted,true);assert.equal(commands.at(-1).type,'pcm.stop');await tick();
    assert.equal(calls.length,1);assert.deepEqual(s.queue,[]);s.close();
  }
});
