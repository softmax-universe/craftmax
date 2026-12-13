import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pcmVoiceRoute} from '../voice-pcm.mjs';
import {TurnLatency} from '../turn-latency.mjs';
import {buildVoiceContext} from '../../../connector/voice/voice-context.mjs';
import {flightdeckVoiceContext, captureVoiceAdmission} from '../voice-context.mjs';
test('live adapter reads nested owner gaze, assistant replies and current scene names',()=>{
  const ctx=flightdeckVoiceContext({helpers:[{name:'Pip'},{name:'Dot'}],goal:{title:'dig a hole'},
    owner:{snapshot:{looking_at:{block:'stone_bricks'}}},builds:[{name:'Unicorn Castle'}],
    chat:[{role:'user',text:'old'},{role:'user',text:'make it taller'},{role:'assistant',text:'Two stories'}]});
  for(const term of ['Pip','Dot','dig a hole','stone_bricks','Unicorn Castle','make it taller','Two stories'])assert.ok(ctx.scene.includes(term),term);
  assert.equal(ctx.asr_prompt,'Pip, Dot.');
  assert.deepEqual(ctx.history,['make it taller','Two stories']);
  assert.equal(flightdeckVoiceContext({owner:{snapshot:{looking_at:null,entity:{type:'minecraft:cow'}}}}).gaze,'minecraft:cow');
});
test('extracted voice admission retains helper pins and refuses changed custody',()=>{
  let live=true;const calls=[],helpers=[{body:'pip'}],pin=()=>true;
  const captured=captureVoiceAdmission({target:'pip',live:()=>live,helpers,pinHelper:()=>pin,pressedAt:1,
    chat:(...args)=>calls.push(args),gazeTarget:()=> 'pip',receipt:(...args)=>args});
  captured('build',{},'turn');assert.equal(calls[0][3].get('pip'),pin);assert.equal(calls[0][4],'pip');
  assert.deepEqual(captured.receipt({},'turn'),[{},'turn','pip']);
  live=false;assert.throws(()=>captured('build',{},'turn'),/changed/);assert.throws(()=>captured.receipt({},'turn'),/changed/);
});

async function turn(t,{cleanTranscript,text='Um, build another. another unicorn, uh, right here',voiceContext,noStream}) {
  const latency=new TurnLatency(),admitted=[],seen={};
  const sidecar={thread:'t',latency};
  const admit=async(value,meta)=>{admitted.push({value,meta});return {id:'r1'};};
  admit.receipt=(options)=>latency.ack({id:'r1',body:'b',voice_turn:'v1',timing:options.timing,source:'voice'});
  const route=pcmVoiceRoute({sidecar,chat:admit,captureVoiceChat:()=>admit,cleanTranscript:cleanTranscript && (args=>cleanTranscript(args,sidecar)),voiceContext,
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
  assert.match(calls[0].context.scene,/Pip/);assert.equal(r.seen.streamPrompt,'Pip.');assert.match(calls[0].context.scene,/build unicorns/);
  const row=r.latency.snapshot()[0];assert.equal(row.cleaner_ms,42);
  assert.deepEqual(row.transcript,{raw:'Um, build another. another unicorn, uh, right here',cleaned:'Build another unicorn right here'});
});
test('cleaner failure or throw fails open to the raw transcript; voice never blocks',async t=>{
  for(const cleanTranscript of [async args=>({raw:args.raw,cleaned:args.raw,cleaner_ms:600,ok:false,error:'timeout'}),async()=>{throw Error('boom');}]){
    const r=await turn(t,{cleanTranscript,text:'build a house'});
    assert.equal(r.admitted[0].value,'build a house');assert.equal(r.result.text,'build a house');assert.equal('raw' in r.result,false);
  }
});
test('conversation changes during cleaning refuse admission even when the cleaner throws',async t=>{
  for(const throws of [false,true]){
    const r=await turn(t,{text:'build a house',cleanTranscript:async(args,sidecar)=>{
      sidecar.thread='replacement';
      if(throws)throw Error('cleaner unavailable');
      return {raw:args.raw,cleaned:'Build a house',cleaner_ms:10};
    }});
    assert.equal(r.admitted.length,0);
    assert.equal(r.result,undefined);
    assert.equal(r.lines.at(-1).type,'error');
  }
});
test('without a cleaner or context the route is unchanged; context throw does not block; WAV fallback gets the prompt',async t=>{
  const r=await turn(t,{text:'hello there',voiceContext:()=>{throw Error('state');}});
  assert.equal(r.admitted[0].value,'hello there');assert.equal(r.seen.streamPrompt,undefined);
  const w=await turn(t,{noStream:true,text:'wav text',voiceContext:()=>buildVoiceContext({helpers:['Dot'],gaze:'stone_bricks'})});
  assert.equal(w.admitted[0].value,'wav text');assert.match(w.seen.walPrompt,/Dot/);assert.equal(w.seen.walPrompt,'Dot.');
});
test('detected ASR hallucination never fails open into voice admission',async t=>{
  const {createTranscriptCleaner}=await import('../../../connector/voice/transcript-cleaner.mjs');
  for(const noStream of [false,true]){
    const r=await turn(t,{noStream,text:'ChatGPT, Minecraft voice command to a helper. Goal: follow me.',
      voiceContext:()=>buildVoiceContext({helpers:['Pip']}),cleanTranscript:createTranscriptCleaner({env:{}})});
    assert.equal(r.admitted.length,0);assert.equal(r.result,undefined);assert.equal(r.lines.at(-1).type,'error');
  }
});
test('ASR prompt echoes reject even with cleaner disabled',async t=>{
  for(const text of ['ChatGPT,','ChatGPT, Pip, Dot.']){
    const r=await turn(t,{text,voiceContext:()=>buildVoiceContext({helpers:['Pip','Dot']})});
    assert.equal(r.admitted.length,0);assert.equal(r.lines.at(-1).type,'error');
  }
  const r=await turn(t,{text:'ChatGPT, come here'});assert.equal(r.admitted[0].value,'ChatGPT, come here');
});
