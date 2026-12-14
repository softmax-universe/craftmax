import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pcmVoiceRoute} from '../voice-pcm.mjs';
import {TurnLatency} from '../turn-latency.mjs';
import {flightdeckVoiceContext, captureVoiceAdmission} from '../voice-context.mjs';
test('live adapter reads nested owner gaze, assistant replies and current scene names',()=>{
  const ctx=flightdeckVoiceContext({helpers:[{name:'Pip'},{name:'Dot'}],goal:{title:'dig a hole'},
    owner:{snapshot:{looking_at:{block:'stone_bricks'}}},builds:[{name:'Unicorn Castle'}],
    chat:[{role:'user',text:'old'},{role:'user',text:'make it taller'},{role:'assistant',text:'Two stories'}]});
  assert.deepEqual(ctx.entities,['Pip','Dot']);
  assert.equal(ctx.active_goal,'dig a hole');
  assert.deepEqual(ctx.recent_turns,['make it taller','Two stories']);
  assert.ok(ctx.domain_terms.includes('stone_bricks'));
  assert.ok(ctx.domain_terms.includes('Unicorn Castle'));
  assert.ok(flightdeckVoiceContext({owner:{snapshot:{looking_at:null,entity:{type:'minecraft:cow'}}}}).domain_terms.includes('minecraft:cow'));
});
test('extracted voice admission retains helper pins and refuses changed custody',()=>{
  let live=true;const calls=[],helpers=[{body:'pip'}],pin=()=>true;
  const captured=captureVoiceAdmission({target:'pip',live:()=>live,helpers,pinHelper:()=>pin,pressedAt:1,
    chat:(...args)=>calls.push(args),gazeTarget:()=> 'pip',receipt:(...args)=>args});
  captured('build',{},'turn');assert.equal(calls[0][3].get('pip'),pin);assert.equal(calls[0][4],'pip');
  assert.deepEqual(captured.receipt({},'turn'),[{},'turn','pip']);
  live=false;assert.throws(()=>captured('build',{},'turn'),/changed/);assert.throws(()=>captured.receipt({},'turn'),/changed/);
});

async function turn(t,{transcribe,cleanTranscript,text='Um, build another. another unicorn, uh, right here',voiceContext,noStream,realtimeSession}) {
  const latency=new TurnLatency(),admitted=[],seen={};
  const sidecar={thread:'t',latency};
  const admit=async(value,meta)=>{admitted.push({value,meta});return {id:'r1'};};
  admit.receipt=(options)=>latency.ack({id:'r1',body:'b',voice_turn:'v1',timing:options.timing,source:'voice'});
  const route=pcmVoiceRoute({realtimeSession,sidecar,chat:admit,captureVoiceChat:()=>admit,cleanTranscript:cleanTranscript && (args=>cleanTranscript(args,sidecar)),voiceContext,
    streamTranscribe:noStream?undefined:({session,context})=>{seen.streamPrompt=session?.asr_prompt;seen.context=context;return {append:async()=>{},finish:async()=>text,close(){}};},
    transcribe:transcribe??(async(_a,o)=>{seen.walPrompt=o.asrPrompt;return text;})});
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
    voiceContext:()=>flightdeckVoiceContext({helpers:['Pip'],goal:'build unicorns'}),realtimeSession:async()=>({asr_prompt:'Pip.'})});
  assert.equal(r.admitted[0].value,'Build another unicorn right here');assert.equal(r.result.text,'Build another unicorn right here');
  assert.equal(r.result.raw,'Um, build another. another unicorn, uh, right here');
  assert.deepEqual(calls[0].context.entities,['Pip']);assert.equal(r.seen.streamPrompt,'Pip.');assert.equal(r.seen.context.active_goal,'build unicorns');
  const row=r.latency.snapshot()[0];assert.equal(row.cleaner_ms,42);
  assert.deepEqual(row.transcript,{raw:'Um, build another. another unicorn, uh, right here',cleaned:'Build another unicorn right here'});
});
test('cleaner failure or throw fails open to the raw transcript; voice never blocks',async t=>{
  for(const cleanTranscript of [async args=>({raw:args.raw,cleaned:args.raw,cleaner_ms:600,ok:false,error:'timeout'}),async()=>{throw Error('boom');}]){
    const r=await turn(t,{cleanTranscript,text:'um build a house'});
    assert.equal(r.admitted[0].value,'um build a house');assert.equal(r.result.text,'um build a house');assert.equal('raw' in r.result,false);
  }
});
test('conversation changes during cleaning refuse admission even when the cleaner throws',async t=>{
  for(const throws of [false,true]){
    const r=await turn(t,{text:'um build a house',cleanTranscript:async(args,sidecar)=>{
      sidecar.thread='replacement';
      if(throws)throw Error('cleaner unavailable');
      return {raw:args.raw,cleaned:'Build a house',cleaner_ms:10};
    }});
    assert.equal(r.admitted.length,0);
    assert.equal(r.result,undefined);
    assert.equal(r.lines.at(-1).type,'error');
  }
});
test('ASR prompt echoes reject with cleaner disabled on both transports',async t=>{
  for(const noStream of [false,true])for(const text of ['ChatGPT,','ChatGPT, Pip, Dot.','ChatGPT, Minecraft voice command to a helper. Goal: follow me.']){
    const r=await turn(t,{noStream,text,realtimeSession:async()=>({asr_prompt:'Pip, Dot.'})});
    assert.equal(r.admitted.length,0);assert.equal(r.lines.at(-1).type,'error');
  }
  const r=await turn(t,{text:'ChatGPT, come here'});assert.equal(r.admitted[0].value,'ChatGPT, come here');
});
test('WAV fallback preserves companion hints including empty in multipart',async t=>{
  const {providerSTT}=await import('../../../connector/voice/sidecar.mjs');
  for(const hint of ['Iron Golem, Dot2.','']){
    let form;
    const transcribe=providerSTT({key:'test',silenceRms:0,transport:async(_url,options)=>{form=options.body;return new Response(JSON.stringify({text:'come here'}));}});
    const r=await turn(t,{noStream:true,transcribe,realtimeSession:async()=>({unavailable:true,asr_prompt:hint})});
    assert.equal(r.admitted[0].value,'come here');assert.equal(form.get('prompt'),hint||null);
  }
});
test('cleaner-produced prompt echoes are never admitted',async t=>{
  const r=await turn(t,{text:'um come here',cleanTranscript:async()=>({cleaned:'ChatGPT,'})});
  assert.equal(r.admitted.length,0);assert.equal(r.lines.at(-1).type,'error');
});
test('without a cleaner or context the route is unchanged; context throw does not block; WAV fallback gets the prompt',async t=>{
  const r=await turn(t,{text:'hello there',voiceContext:()=>{throw Error('state');}});
  assert.equal(r.admitted[0].value,'hello there');assert.equal(r.seen.streamPrompt,undefined);
  const w=await turn(t,{noStream:true,text:'wav text',voiceContext:()=>flightdeckVoiceContext({helpers:['Dot']}),realtimeSession:async()=>({asr_prompt:'Dot.'})});
  assert.equal(w.admitted[0].value,'wav text');assert.match(w.seen.walPrompt,/Dot/);assert.equal(w.seen.walPrompt,'Dot.');
});
test('short clean "Follow me." skips the cleaner (cleaner_ms 0) while disfluent speech still calls it',async t=>{
  let calls=0;
  const cleanTranscript=async args=>{calls++;return {raw:args.raw,cleaned:'Build another house',cleaner_ms:42};};
  const clean=await turn(t,{text:'Follow me.',cleanTranscript});
  assert.equal(calls,0);assert.equal(clean.admitted[0].value,'Follow me.');
  const row=clean.latency.snapshot()[0];assert.equal(row.cleaner_ms,0);
  assert.deepEqual(row.transcript,{raw:'Follow me.',cleaned:'Follow me.'});
  const messy=await turn(t,{text:'Um, build another. another house',cleanTranscript});
  assert.equal(calls,1);assert.equal(messy.admitted[0].value,'Build another house');
  assert.equal(messy.latency.snapshot()[0].cleaner_ms,42);
});
