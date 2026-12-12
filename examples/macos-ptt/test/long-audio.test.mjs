import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../state.mjs';
import {FrameReader} from '../frames.mjs';
import {DeckClient} from '../client.mjs';
import {MAX_NATIVE_FRAME,MAX_AUDIO_BASE64,MAX_STT_BYTES,OPENAI_STT_UPLOAD_LIMIT,MAX_TURN_SECONDS} from '../limits.mjs';

// 16-bit PCM WAV with a 44-byte header; seconds at rate/channels.
function wav(seconds,rate=16000,channels=1){
  const data=Buffer.alloc(seconds*rate*channels*2,1),b=Buffer.alloc(44);
  b.write('RIFF');b.writeUInt32LE(36+data.length,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(channels,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*channels*2,28);
  b.writeUInt16LE(channels*2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(data.length,40);
  return Buffer.concat([b,data]);
}
const frame=(type,id,audio)=>JSON.stringify({type,id,audio:audio.toString('base64')})+'\n';
function harness(){
  const uploads=[],logs=[];
  const s=new Session({client:{transcribe:async(a,signal)=>{uploads.push(a);return {accepted:true,text:'ok'};}},log:m=>logs.push(m)});
  s.device({type:'focus',active:true});
  return {s,uploads,logs};
}

test('limits cover 120 s of 48 kHz stereo and stay within the provider upload cap',()=>{
  assert.ok(MAX_TURN_SECONDS>=120);
  assert.ok(MAX_STT_BYTES>=wav(120,48000,2).length);
  assert.ok(MAX_STT_BYTES<=OPENAI_STT_UPLOAD_LIMIT);
  assert.ok(MAX_AUDIO_BASE64>=Math.ceil(MAX_STT_BYTES/3)*4);
  assert.ok(MAX_NATIVE_FRAME>MAX_AUDIO_BASE64);
  assert.ok(MAX_NATIVE_FRAME>=12_000_000);
});

test('90 s and 120 s push-to-talk WAV frames pass reader, session and client intact',async()=>{
  for(const [seconds,rate,channels] of [[90,16000,1],[120,16000,1],[120,48000,2]]) {
    const audio=wav(seconds,rate,channels),{s,uploads}=harness(),oversize=[];
    const reader=new FrameReader({maxFrame:MAX_NATIVE_FRAME,onOversize:n=>oversize.push(n),onFrame:line=>s.device(JSON.parse(line))});
    s.device({type:'start',id:1});
    const text=frame('audio',1,audio);
    // Deliver in odd-sized pipe-like chunks.
    for(let i=0;i<text.length;i+=65536+7)reader.push(text.slice(i,i+65536+7));
    await s.pending;
    assert.deepEqual(oversize,[]);assert.equal(uploads.length,1);assert.ok(uploads[0].equals(audio));
    // The real client accepts the same buffer.
    let sent;const client=new DeckClient({origin:'http://127.0.0.1:25800',transport:async(_u,o)=>{sent=o;return Response.json({accepted:true,text:'x'});}});
    await client.transcribe(audio);assert.equal(sent.body.length,audio.length);
  }
});

test('client refuses WAV above the STT cap instead of uploading it',async()=>{
  const client=new DeckClient({origin:'http://127.0.0.1:25800',transport:async()=>{throw Error('must not upload');}});
  await assert.rejects(client.transcribe(Buffer.concat([wav(1),Buffer.alloc(MAX_STT_BYTES)])),/Invalid\/oversized WAV/);
});

test('oversized frame is dropped without fatal action and the next turn works',async()=>{
  const {s,uploads,logs}=harness(),oversize=[];
  const reader=new FrameReader({maxFrame:MAX_NATIVE_FRAME,onOversize:n=>{oversize.push(n);s.cancel();},onFrame:line=>s.device(JSON.parse(line))});
  s.device({type:'start',id:1});
  const huge='{"type":"audio","id":1,"audio":"'+'A'.repeat(MAX_NATIVE_FRAME+10)+'"}\n';
  for(let i=0;i<huge.length;i+=1_000_000)reader.push(huge.slice(i,i+1_000_000)); // no newline until the very end
  assert.equal(oversize.length,1,'warned exactly once');
  assert.equal(s.recording,null,'turn state reset');
  assert.equal(reader.pending.length<=MAX_NATIVE_FRAME,true,'memory bounded');
  const next=wav(2);
  reader.push(frame('start',2,Buffer.alloc(0)));
  s.device({type:'start',id:3});
  reader.push(frame('audio',3,next));await s.pending;
  assert.equal(oversize.length,1);assert.equal(uploads.length,1);assert.ok(uploads[0].equals(next));
  assert.ok(!logs.some(m=>/fatal|exit/i.test(m)));
});

test('oversized frame arriving whole inside one chunk is skipped and following frames survive',()=>{
  const lines=[],oversize=[];
  const reader=new FrameReader({maxFrame:100,onOversize:n=>oversize.push(n),onFrame:l=>lines.push(l)});
  reader.push('ok1\n'+'x'.repeat(500)+'\nok2\n');
  assert.deepEqual(lines,['ok1','ok2']);assert.equal(oversize.length,1);
});

test('Session discards an over-cap audio string with a log, not a throw',()=>{
  const {s,uploads,logs}=harness();s.device({type:'start',id:1});
  s.device({type:'audio',id:1,audio:'A'.repeat(MAX_AUDIO_BASE64+1)});
  assert.equal(uploads.length,0);assert.ok(logs.includes('Invalid audio discarded'));
  s.device({type:'start',id:2});assert.equal(s.recording,2);
});
