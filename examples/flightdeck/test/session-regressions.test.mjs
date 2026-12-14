import {FlightPrimitives} from '../flight-primitives.mjs';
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
  await assert.rejects(refused('helper hud h_pip clear',()=>true),/rejected: helper: HUD body unavailable/);assert.equal(calls,1);
});

test('real SSE model-port usage reaches numeric turn prompt/cache telemetry',async t=>{
  const primitives=new FlightPrimitives();t.after(()=>primitives.close());
  const latency=new TurnLatency();latency.bind(primitives);latency.ack({id:'turn',body:'h_pip'});
  const port=await nativeModelPortFromConfig({env:{OPENAI_API_KEY:'fixture',LLM_MODEL:'test'},usageLogger:{record(){}},fetchImpl:async()=>new Response([
    'data: '+JSON.stringify({choices:[{index:0,delta:{content:'{"ok":true}'},finish_reason:null}]}),
    'data: '+JSON.stringify({choices:[],usage:{prompt_tokens:320,prompt_tokens_details:{cached_tokens:256},completion_tokens:4}}),
    'data: [DONE]',
  ].join('\n\n')+'\n\n',{headers:{'content-type':'text/event-stream'}})});
  const dispatch=latencyDispatch(latency,'turn',port.dispatch);
  const reply=await dispatch({kind:'llm.complete',correlation_id:'turn',payload:{purpose:'test',prompt:'Hi',schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok'],additionalProperties:false}}});
  assert.deepEqual(reply.payload.reply,{ok:true});
  await latency.tail;
  const row=latency.snapshot()[0];assert.equal(row.prompt_tokens,320);assert.equal(row.cached_tokens,256);
  const preflight=row.preflight_ms;
  await new Promise(r=>setTimeout(r,20));await dispatch({kind:'llm.complete',correlation_id:'turn',payload:{purpose:'test',prompt:'Hi',schema:{type:'object'}}});
  assert.equal(latency.snapshot()[0].preflight_ms,preflight,'later calls do not overwrite first preflight');
});

import { EventEmitter } from 'node:events';
import { Sidecar } from '../sidecar.mjs';
import { summarizeRequests, runConcierge } from '../fast-concierge.mjs';

test('Factory outcome survives the core read-only summary hop without raw ticket IDs', async t => {
  const primitives = new FlightPrimitives(); t.after(() => primitives.close());
  const ticket = 'a'.repeat(32);
  const factory = summarizeRequests([{ id: ticket, title: 'Jump', status: 'failed',
    outcome_summary: 'requires_new_primitive' }]);
  assert.equal(JSON.stringify(factory).includes(ticket), false);
  let calls = 0;
  const result = await runConcierge({ primitives, correlation_id: 'd'.repeat(32),
    context: { addressed_body: 'pip', factory_summary: JSON.stringify(factory) },
    text: 'What happened to your factory request?', dispatch: async ({ payload }) => {
      assert.ok(!payload.prompt.includes(ticket));
      if (++calls === 1) return { kind: 'llm.reply', payload: { reply: { load_context: true } } };
      assert.match(payload.prompt, /Jump/); assert.match(payload.prompt, /failed/);
      assert.match(payload.prompt, /requires_new_primitive/);
      return { kind: 'llm.reply', payload: { reply: { face_reply: {kind:'answer', text:'Jump failed: requires a new primitive.'} } } };
    } });
  assert.equal(calls, 2); assert.equal(result.decision.route_slow, null);
  assert.match(result.decision.face_reply, /Jump failed/);
});

// The native host may reuse guest-local action IDs between turns; ingress must scope them.
test('Flightdeck retains 24 messages over turns and noisy SSE snapshots', () => {
  const sidecar = new Sidecar(); sidecar.pinThread('session');
  for (let turn=0; turn<12; turn++) {
    sidecar.emit('chat.message',{thread:'session',id:`u${turn}`,role:'user',text:`Request ${turn}`});
    sidecar.emit('state.update',{status:{busy:true}});
    sidecar.emit('chat.message',{thread:'session',id:`p${turn}`,role:'cogent',text:`Reply ${turn}`});
    sidecar.emit('state.update',{status:{busy:false}});
    sidecar.emit('bus',{wire:'x'.repeat(50000)});
  }
  assert.equal(sidecar.snapshot().chat.length,24);
  const res = new EventEmitter(); let frame;
  Object.assign(res,{writableLength:0,writeHead(){},write(value){frame=value;return true;}});
  sidecar.stream({},res); res.emit('close');
  const snapshot = JSON.parse(frame.split('data: ')[1].trim());
  assert.equal(snapshot.chat.length,24);
  assert.equal(snapshot.chat[0].text,'Request 0');
  assert.ok(Buffer.byteLength(frame)<524400);
  for(let i=0;i<120;i++) sidecar.emit('chat.message',{thread:'session',id:`extra${i}`,text:'hello'});
  assert.equal(sidecar.snapshot().chat.length,100);
});

