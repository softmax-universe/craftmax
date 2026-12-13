import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocketServer,WebSocket} from 'ws';
import {once} from 'node:events';
import {realtimeSTT,pcmWav} from '../voice/realtime-stt.mjs';
const wait=async predicate=>{for(let i=0;i<200 && !predicate();i++)await new Promise(r=>setTimeout(r,2));assert.ok(predicate());};
async function fixture(t,{complete=true}={}){
  const wss=new WebSocketServer({port:0,host:'127.0.0.1'});await once(wss,'listening');
  t.after(()=>{for(const c of wss.clients)c.terminate();wss.close();});
  const frames=[],partials=[];let peer,n=0,connection;
  wss.on('connection',ws=>{peer=ws;ws.on('message',raw=>{
    const e=JSON.parse(raw);frames.push(e);
    const send=e=>ws.send(JSON.stringify(e));
    if(e.type==='session.update')send({type:'session.updated'});
    if(e.type==='input_audio_buffer.commit'){
      const item_id=`item${++n}`;send({type:'input_audio_buffer.committed',item_id});
      send({type:'conversation.item.input_audio_transcription.delta',item_id,delta:`word${n}`});
      if(complete)send({type:'conversation.item.input_audio_transcription.completed',item_id,transcript:`word${n}`});
    }
  });});
  const create=realtimeSTT({realtimeSession:async()=>({token:'test-key',url:'wss://api.openai.com/v1/realtime?intent=transcription',session_update:{type:'session.update',session:{audio:{input:{turn_detection:null}}}}}),timeoutMs:100,connect:(url,options)=>{connection={url,options};return new WebSocket(`ws://127.0.0.1:${wss.address().port}`);}});
  const stream=create({onPartial:text=>partials.push(text)});t.after(()=>stream.close());
  return {stream,frames,partials,peer:()=>peer,connection:()=>connection};
}
test('real WS receives PCM before finish, commits during hold and emits ordered live partials',async t=>{
  const f=await fixture(t);for(let i=0;i<10;i++)await f.stream.append(Buffer.alloc(4800,i));
  await wait(()=>f.partials.includes('word1'));
  assert.equal(f.frames.filter(e=>e.type==='input_audio_buffer.append').length,10);
  assert.equal(f.connection().url,'wss://api.openai.com/v1/realtime?intent=transcription');
  assert.equal(f.connection().options.headers.Authorization,'Bearer test-key');
  assert.equal(f.connection().options.maxPayload,65536);
  assert.equal(f.connection().options.handshakeTimeout,100);
  assert.equal(f.frames[0].session.audio.input.turn_detection,null);
  // All speech is already final: release returns cached text without another message.
  const count=f.frames.length;assert.equal(await f.stream.finish(),'word1');assert.equal(f.frames.length,count);
});
test('short final PCM tail is padded to provider minimum, committed and joined once',async t=>{
  const f=await fixture(t);await f.stream.append(Buffer.alloc(2400));assert.equal(await f.stream.finish(),'word1');
  assert.deepEqual(f.frames.map(e=>e.type),['session.update','input_audio_buffer.append','input_audio_buffer.append','input_audio_buffer.commit']);
  assert.equal(Buffer.from(f.frames[2].audio,'base64').length,2400);
});
test('socket loss and missing final fail boundedly for HTTP fallback',async t=>{
  const f=await fixture(t,{complete:false});await f.stream.append(Buffer.alloc(4800));
  await assert.rejects(f.stream.finish(),/timeout/);
  f.peer().terminate();await new Promise(r=>setTimeout(r,5));await assert.rejects(f.stream.append(Buffer.alloc(4800)));
});
test('fallback WAV preserves PCM and exact 24 kHz mono header',()=>{
  const b=Buffer.alloc(4800,3),wav=pcmWav(b);assert.equal(wav.readUInt32LE(40),4800);assert.equal(wav.readUInt32LE(24),24000);assert.deepEqual(wav.subarray(44),b);
});
