import test from 'node:test';
import assert from 'node:assert/strict';
import {cogletVoice} from '../coglet-voice.mjs';
import {configuredVoice} from '../voice.mjs';

test('voice facade lazily routes both RPCs through a dedicated process without credentials in requests',async()=>{
  const calls=[];let options,closed=false;
  const voice=cogletVoice({bin:'companion',env:{OPENAI_API_KEY:'host-only'},createProcess:o=>{
    options=o;return {request:async command=>{calls.push(command);return {cleaned:'Build',asr_prompt:'Pip.'};},close:()=>{closed=true;}};
  }});
  assert.equal(options,undefined);
  const context={entities:['Pip'],active_goal:'build a house'};
  await voice.realtimeSession({context});await voice.cleanTranscript({raw:'um build',context});
  assert.equal(options.env.OPENAI_API_KEY,'host-only');assert.deepEqual(options.args,['--voice']);
  assert.deepEqual(calls,[{op:'voice.realtime_session',context},{op:'voice.clean_transcript',raw:'um build',context}]);
  assert.ok(!JSON.stringify(calls).includes('host-only'));
  await voice.close();assert.equal(closed,true);
});
test('configured voice delegates cleaner and STT configuration rather than constructing prompts',async()=>{
  const calls=[];const companion={realtimeSession:async a=>{calls.push(a);return {};},cleanTranscript:async a=>{calls.push(a);return {cleaned:a.raw};},close(){}};
  const voice=configuredVoice({OPENAI_API_KEY:'test'},companion);
  assert.equal(voice.realtimeSession,companion.realtimeSession);assert.equal(voice.cleanTranscript,companion.cleanTranscript);
  await voice.cleanTranscript({raw:'hello'});assert.deepEqual(calls,[{raw:'hello'}]);
  assert.equal(configuredVoice({OPENAI_API_KEY:'test',VOICE_CLEANER:'off'},companion).cleanTranscript,undefined);
});
test('cleaner transport deadline and cancellation fail open at the route boundary without retrying RPC',async()=>{
  let calls=0;const voice=cogletVoice({createProcess:()=>({request:()=>{calls++;return new Promise(()=>{});},close(){}})});
  const started=Date.now();await assert.rejects(voice.cleanTranscript({raw:'hello'}),/timed out/);
  assert.ok(Date.now()-started<1500);assert.equal(calls,1);
  const abort=new AbortController();abort.abort();await assert.rejects(async()=>voice.cleanTranscript({raw:'hello',signal:abort.signal}));assert.equal(calls,1);
});
