import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../state.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const audio=Buffer.alloc(76);audio.write('RIFF');audio.write('WAVE',8);
const start=(s,id=1)=>s.device({type:'start',id});
const release=(s,id=1)=>s.device({type:'audio',id,audio:audio.toString('base64')});
const focus=(s,active=true)=>s.device({type:'focus',active});
const reply=(s,id='reply')=>s.event('chat.message',{data:{id,role:'cogent',text:'hello'}});
function harness(options={}){const uploads=[],speech=[],played=[],logs=[];const s=new Session({client:{transcribe:async(...a)=>{uploads.push(a);return {accepted:true};},speak:async(...a)=>{speech.push(a);return Buffer.from('mp3');}},play:async(...a)=>played.push(a),log:m=>logs.push(m),...options});return {s,uploads,speech,played,logs};}
const tick=()=>new Promise(r=>setImmediate(r));
test('foreign focus, orphan releases, repeats, duplicate audio and stale IDs never upload',async()=>{
  const {s,uploads}=harness();start(s);release(s);assert.equal(uploads.length,0);
  focus(s);start(s,2);start(s,2);release(s,1);assert.equal(uploads.length,0);release(s,2);release(s,2);await s.pending;
  assert.equal(uploads.length,1);assert.deepEqual(uploads[0][0],audio);
  start(s,1);release(s,1);assert.equal(uploads.length,1);
});
test('native key-down prewarms once while recording; a slow/failed refresh never gates upload',async()=>{
  let warms=0,uploads=0;
  const {s}=harness({client:{prewarm:()=>{warms++;return Promise.reject(Error('offline'));},transcribe:async()=>{uploads++;return {accepted:true};}}});
  start(s);assert.equal(warms,0);focus(s);start(s,2);start(s,2);
  assert.equal(warms,1);assert.equal(uploads,0);assert.equal(s.recording,2);
  release(s,2);await s.pending;assert.equal(uploads,1);assert.equal(warms,1);
  s.client.prewarm=()=>{warms++;return new Promise(()=>{});};start(s,3);release(s,3);
  await s.pending;assert.equal(uploads,2);assert.equal(warms,2);s.close();
});
test('blur/cancel/exit discard audio and abort pending STT; late success is silent',async()=>{
  const pending=deferred(),calls=[],logs=[];
  const {s}=harness({client:{transcribe:(...a)=>{calls.push(a);return pending.promise;}},log:m=>logs.push(m)});
  focus(s);start(s);focus(s,false);release(s);assert.equal(calls.length,0);
  focus(s);start(s,2);s.device({type:'cancel',id:2});release(s,2);assert.equal(calls.length,0);
  start(s,3);release(s,3);assert.equal(calls.length,1);focus(s,false);assert.equal(calls[0][1].aborted,true);
  pending.resolve({accepted:true,text:'late speech'});await s.pending;assert.ok(!logs.some(m=>m.includes('admitted')||m.includes('You:')));
  s.close();focus(s);start(s,4);release(s,4);assert.equal(calls.length,1);
});
test('admitted STT prints sanitized transcript in terminal log',async()=>{
  const {s,logs}=harness({client:{transcribe:async()=>({accepted:true,text:'build a tower\nnow'})}});
  focus(s);start(s);release(s);await s.pending;
  assert.ok(logs.some(m=>m==='You: "build a tower now" (sent to Pip)'));
});
test('failed/uncertain STT never retries; next distinct physical turn may proceed',async()=>{
  let count=0;const {s}=harness({client:{transcribe:async()=>{count++;throw Error('uncertain');}}});
  focus(s);start(s);release(s);await s.pending;assert.equal(count,1);release(s);assert.equal(count,1);
  start(s,2);release(s,2);await s.pending;assert.equal(count,2);
});
test('TTS opt-in, snapshots/history/duplicates/user messages/foreign focus are silent',async()=>{
  const muted=harness();focus(muted.s);reply(muted.s);assert.equal(muted.speech.length,0);
  const {s,speech,played}=harness({tts:true});focus(s);reply(s,'before-snapshot');assert.equal(speech.length,0);
  s.event('snapshot',{chat:[{id:'old'}]});reply(s,'old');reply(s,'before-snapshot');
  s.event('chat.message',{data:{id:'owner',role:'user',text:'hi'}});assert.equal(speech.length,0);
  reply(s,'new');reply(s,'new');await tick();assert.equal(speech.length,1);assert.equal(played.length,1);
  focus(s,false);reply(s,'blur');await tick();assert.equal(speech.length,1);
});
test('barge-in and focus loss abort synthesis, discard late audio and queued replies',async()=>{
  const pending=deferred(),calls=[],played=[];
  const {s}=harness({tts:true,client:{speak:(...a)=>{calls.push(a);return pending.promise;},transcribe:async()=>({accepted:true})},play:async a=>played.push(a)});
  s.event('snapshot',{chat:[]});focus(s);reply(s,'one');reply(s,'two');assert.equal(calls.length,1);
  start(s);assert.equal(calls[0][1].aborted,true);reply(s,'during-mic');release(s);reply(s,'during-upload');
  pending.resolve(Buffer.from('late'));await tick();assert.equal(played.length,0);assert.equal(calls.length,1);
  focus(s,false);reply(s,'after-blur');assert.equal(calls.length,1);
});
