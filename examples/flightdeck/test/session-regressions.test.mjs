// Deterministic transport/telemetry regressions, not live inference or physical proof.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHudSync, voiceHudLabel } from '../hud.mjs';
import { hudRconSender } from '../hud-rcon.mjs';
import { TurnLatency, latencyDispatch } from '../turn-latency.mjs';
import { nativeModelPortFromConfig } from '../native-product.mjs';
const tick = () => new Promise(setImmediate);

test('single transient RCON failure recovers silently before sidecar error', async () => {
  const errors=[], commands=[], timeouts=[]; let connections=0, closes=0;
  const send=hudRconSender({host:'127.0.0.1',port:1234,password:'fixture'},async options=>{
    timeouts.push(options.timeoutMs);connections++;
    if(connections===1)throw Error('transient contention');
    return {async run(command,admit){assert.equal(admit(),true);commands.push(command);return 'helper: HUD updated';},close(){closes++;}};
  });
  const hud=createHudSync({body:'h_pip',send,onError:e=>errors.push(e),schedule:()=>({unref(){}}),unschedule(){}});
  hud.voiceHud({state:'partial',turn:'v1',text:'Build "it" \\ now\nnext\u2028line\u0000bad\ud800'});
  await tick();await tick();
  assert.deepEqual(errors,[]);assert.deepEqual(timeouts,[3000,3000]);assert.equal(closes,1);
  assert.equal(commands.length,1);assert.ok(commands[0].isWellFormed());
  assert.doesNotMatch(commands[0],/[\p{Cc}\p{Cf}\u2028\u2029]/u);
  assert.equal(commands[0],`helper hud h_pip ${voiceHudLabel({state:'partial',text:'Build "it" \\ now\nnext\u2028line\u0000bad\ud800'})}`);
  await hud.close();
});

test('HUD transport retries only once, never after custody loss or command refusal',async()=>{
  let calls=0, live=true;
  const send=hudRconSender({},async()=>{calls++;throw Error('down');});
  await assert.rejects(send('helper hud h_pip clear',()=>true),/down/);assert.equal(calls,2);
  calls=0;
  const revoked=hudRconSender({},async()=>{calls++;live=false;throw Error('down');});
  await assert.rejects(revoked('helper hud h_pip clear',()=>live),/down/);assert.equal(calls,1);
  calls=0;
  const refused=hudRconSender({},async()=>({async run(){calls++;return 'helper: HUD body unavailable';},close(){}}));
  await assert.rejects(refused('helper hud h_pip clear',()=>true),/rejected/);assert.equal(calls,1);
});

test('real SSE model-port usage reaches numeric turn prompt/cache telemetry',async()=>{
  const latency=new TurnLatency();latency.ack({id:'turn',body:'h_pip'});
  const port=await nativeModelPortFromConfig({env:{OPENAI_API_KEY:'fixture',LLM_MODEL:'test'},usageLogger:{record(){}},fetchImpl:async()=>new Response([
    'data: '+JSON.stringify({choices:[{index:0,delta:{content:'{"ok":true}'},finish_reason:null}]}),
    'data: '+JSON.stringify({choices:[],usage:{prompt_tokens:320,prompt_tokens_details:{cached_tokens:256},completion_tokens:4}}),
    'data: [DONE]',
  ].join('\n\n')+'\n\n',{headers:{'content-type':'text/event-stream'}})});
  const dispatch=latencyDispatch(latency,'turn',port.dispatch);
  const reply=await dispatch({kind:'llm.complete',correlation_id:'turn',payload:{purpose:'test',prompt:'Hi',schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok'],additionalProperties:false}}});
  assert.deepEqual(reply.payload.reply,{ok:true});
  const row=latency.snapshot()[0];assert.equal(row.prompt_tokens,320);assert.equal(row.cached_tokens,256);
  const preflight=row.preflight_ms;
  await new Promise(r=>setTimeout(r,20));await dispatch({kind:'llm.complete',correlation_id:'turn',payload:{purpose:'test',prompt:'Hi',schema:{type:'object'}}});
  assert.equal(latency.snapshot()[0].preflight_ms,preflight,'later calls do not overwrite first preflight');
});
