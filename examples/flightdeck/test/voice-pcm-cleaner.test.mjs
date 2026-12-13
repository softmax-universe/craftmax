import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pcmVoiceRoute} from '../voice-pcm.mjs';
import {TurnLatency} from '../turn-latency.mjs';
import {buildVoiceContext} from '../../../connector/voice/voice-context.mjs';

async function turn(t,{cleanTranscript,text='Um, build another. another unicorn, uh, right here',voiceContext,noStream}) {
  const latency=new TurnLatency(),admitted=[],seen={};
  const sidecar={thread:'t',latency};
  const admit=async(value,meta)=>{admitted.push({value,meta});return {id:'r1'};};
  admit.receipt=(options)=>latency.ack({id:'r1',body:'b',voice_turn:'v1',timing:options.timing,source:'voice'});
  const route=pcmVoiceRoute({sidecar,chat:admit,captureVoiceChat:()=>admit,cleanTranscript,voiceContext,
    streamTranscribe:noStream?undefined:({prompt})=>{seen.streamPrompt=prompt;return {append:async()=>{},finish:async()=>text,close(){}};},
    transcribe:async(_a,o)=>{seen.walPrompt=o.prompt;return text;}});
  const server=createServer((req,res)=>{route(req,res,(code,body)=>res.writeHead(code).end(JSON.stringify(body))).catch(()=>res.destroy());});
  await once(server.listen(0,'127.0.0.1'),'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const body=JSON.stringify({type:'pcm',audio:Buffer.alloc(4800).toString('base64')})+'\n'+JSON.stringify({type:'commit',timing:{}})+'\n';
  const r=await fetch(`http://127.0.0.1:${server.address().port}/`,{method:'POST',headers:{'content-type':'application/x-ndjson','x-craftmax-voice-turn':'v1'},body});
  const lines=(await r.text()).trim().split('\n').map(l=>JSON.parse(l));
  return {admitted,lines,latency,seen,result:lines.findLast(l=>l.type==='result')};
}
test('cleaned text replaces raw before admit(), result/HUD text and telemetry log raw, cleaned, cleaner_ms',async t=>{
  const calls=[];
  const r=await turn(t,{cleanTranscript:async args=>{calls.push(args);return {raw:args.raw,cleaned:'Build another unicorn right here',cleaner_ms:42};},
    voiceContext:()=>buildVoiceContext({helpers:['Pip'],goal:'build unicorns'})});
  assert.equal(r.admitted[0].value,'Build another unicorn right here');assert.equal(r.result.text,'Build another unicorn right here');
  assert.equal(r.result.raw,'Um, build another. another unicorn, uh, right here');
  assert.match(calls[0].context.scene,/Pip/);assert.match(r.seen.streamPrompt,/build unicorns/);
  const row=r.latency.snapshot()[0];assert.equal(row.cleaner_ms,42);
  assert.deepEqual(row.transcript,{raw:'Um, build another. another unicorn, uh, right here',cleaned:'Build another unicorn right here'});
});
test('cleaner failure or throw fails open to the raw transcript; voice never blocks',async t=>{
  for(const cleanTranscript of [async args=>({raw:args.raw,cleaned:args.raw,cleaner_ms:600,ok:false,error:'timeout'}),async()=>{throw Error('boom');}]){
    const r=await turn(t,{cleanTranscript,text:'build a house'});
    assert.equal(r.admitted[0].value,'build a house');assert.equal(r.result.text,'build a house');assert.equal('raw' in r.result,false);
  }
});
test('without a cleaner or context the route is unchanged; context throw does not block; WAV fallback gets the prompt',async t=>{
  const r=await turn(t,{text:'hello there',voiceContext:()=>{throw Error('state');}});
  assert.equal(r.admitted[0].value,'hello there');assert.equal(r.seen.streamPrompt,undefined);
  const w=await turn(t,{noStream:true,text:'wav text',voiceContext:()=>buildVoiceContext({helpers:['Dot'],gaze:'stone_bricks'})});
  assert.equal(w.admitted[0].value,'wav text');assert.match(w.seen.walPrompt,/Dot/);assert.match(w.seen.walPrompt,/stone_bricks/);
});
