import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FlightPrimitives} from '../flight-primitives.mjs';
import {runConcierge, CONCIERGE_SCHEMA} from '../fast-concierge.mjs';
import {TurnLatency} from '../turn-latency.mjs';
import {createModelPort, scriptedBackend} from '../../../minds/model-port/port.js';
const turn=n=>n.toString(16).padStart(32,'0');
function fixture(t) {const primitives=new FlightPrimitives();t.after(()=>primitives.close());return primitives;}
function dispatch(decide) {return createModelPort({backend:scriptedBackend(decide)}).dispatch;}
test('real core: clarify suppresses malicious handoff; next answer retains exchange',async t=>{
 const primitives=fixture(t);let n=0;
 const port=dispatch(request=>{n++;const p=JSON.parse(request.prompt);
  assert.ok(request.systemPrompt.includes('Fast concierge'));
  if(n===1)return {face_reply:{kind:'clarify',text:'How deep?'},route_slow:{mode:'start',intent:'dig',context_hint:null}};
  assert.ok(JSON.stringify(p).includes('How deep?'));
  return {face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:'Dig twenty blocks deep',context_hint:''}};
 });
 const a=await runConcierge({primitives,dispatch:port,context:{addressed_body:'pip'},text:'Dig a hole',correlation_id:turn(1)});
 assert.equal(a.decision.route_slow,null);assert.equal(a.decision.face_reply,'How deep?');
 const b=await runConcierge({primitives,dispatch:port,context:{addressed_body:'pip'},text:'Twenty deep',correlation_id:turn(2)});
 assert.equal(b.decision.route_slow.intent,'Dig twenty blocks deep');
});
test('real core: one read-only summary hop, bounded prompts and no invented physical capability',async t=>{
 const primitives=fixture(t);let calls=0;
 const result=await runConcierge({primitives,context:{addressed_body:'pip',factory_summary:'House summary',user:{position:'🙂'.repeat(3000)}},text:'🙂'.repeat(5000),correlation_id:turn(3),dispatch:dispatch(request=>{
  calls++;assert.ok(Buffer.byteLength(request.systemPrompt)+Buffer.byteLength(request.prompt)<=10000);
  if(calls===1){assert.ok(!request.prompt.includes('House summary'));return {load_context:true};}
  assert.ok(request.prompt.includes('House summary'));
  return {face_reply:{kind:'answer',text:'Here is the summary.'},route_slow:null};
 })});
 assert.equal(calls,2);assert.equal(result.decision.route_slow,null);
});
test('real core: malformed decision preserves owner work and status needs no inference',async t=>{
 const primitives=fixture(t);
 const a=await runConcierge({primitives,context:{addressed_body:'pip'},text:'Do something',correlation_id:turn(4),dispatch:dispatch(()=>({physical_action:'dig'}))});
 assert.deepEqual(a.decision.route_slow,{mode:'start',intent:'Do something',context_hint:''});
 assert.equal(a.decision.face_reply,'On it now.');
 const b=await runConcierge({primitives,context:{addressed_body:'pip'},text:'What are you working on?',correlation_id:turn(5),dispatch:()=>{throw Error('must not infer')}});
 assert.equal(b.turns,0);assert.equal(b.decision.route_slow,null);
});
test('real core ledger: ack before slow inference; all four milestones and zero token samples',async t=>{
 const primitives=fixture(t),events=[];
 const ledger=new TurnLatency({emit:(kind,data)=>events.push([kind,data])});ledger.bind(primitives);
 ledger.ack({id:turn(6),body:'pip',timing:{t_submit:Date.now()-20}});
 await ledger.tail;
 assert.equal(events[0][0],'turn.ack');assert.ok(events[0][1].submit_to_ack_ms<250);
 assert.equal(ledger.snapshot()[0].submit_to_first_reply_ms,null);
 await ledger.stage(turn(6),{prompt_tokens:30,cached_tokens:0,llm_ttft_ms:5});
 await ledger.milestone(turn(6),'submit_to_first_reply_ms');
 const first=ledger.snapshot()[0].submit_to_first_reply_ms;
 await ledger.milestone(turn(6),'submit_to_first_reply_ms');
 await ledger.milestone(turn(6),'submit_to_first_action_ms');
 assert.equal(ledger.snapshot()[0].submit_to_first_reply_ms,first);
 assert.equal(ledger.snapshot()[0].cached_tokens,0);
 assert.ok(ledger.snapshot()[0].submit_to_first_action_ms>=first);
 assert.equal(ledger.rolling.cached_tokens.p50,0);
});
test('core lifecycle projection reports active and then idle without inference',async t=>{
 const primitives=fixture(t);
 for(const busy of [true,false]) {
  const result=await runConcierge({primitives,context:{addressed_body:'pip',busy},text:'status',correlation_id:turn(busy?7:8),dispatch:()=>{throw Error('must not infer')}});
  assert.match(result.decision.face_reply,new RegExp(busy?'Verified body steps 0':'Body is idle'));
 }
});
test('bridge isolates overlapping input and ignores model results after its wall deadline',async t=>{
 const primitives=fixture(t);let release, entered;
 const started=new Promise(r=>entered=r);
 const pending=runConcierge({primitives,context:{addressed_body:'pip'},text:'dig',correlation_id:turn(9),timeoutMs:2000,dispatch:()=>{entered();return new Promise(r=>release=r);}});
 // Attach the rejection handler before awaiting the replacement, so a slow
 // runner cannot surface an unhandled timeout while the core starts up.
 const expired=assert.rejects(pending,/timeout/i);
 await started;
 const replacement=await runConcierge({primitives,context:{addressed_body:'pip'},text:'build',correlation_id:turn(10),dispatch:dispatch(()=>({face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:'Build a house',context_hint:''}}))});
 assert.equal(replacement.decision.route_slow.intent,'Build a house');
 await expired;
 release({kind:'llm.reply',payload:{reply:{face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:'dig',context_hint:''}}}});
 const result=await runConcierge({primitives,context:{addressed_body:'pip'},text:'status',correlation_id:turn(11),dispatch:()=>{throw Error('must not infer')}});
 assert.equal(result.decision.route_slow,null);
});
test('custody generation does not inherit an earlier conversation',async t=>{
 const primitives=fixture(t);
 await runConcierge({primitives,context:{addressed_body:'pip',primitive_target:'pip:1'},text:'secret old request',correlation_id:turn(13),dispatch:dispatch(()=>({face_reply:{kind:'answer',text:'Old answer.'}}))});
 await runConcierge({primitives,context:{addressed_body:'pip',primitive_target:'pip:2'},text:'new request',correlation_id:turn(14),dispatch:dispatch(request=>{assert.ok(!request.prompt.includes('secret old request'));return {face_reply:{kind:'answer',text:'New answer.'}};})});
});
test('failed core admissions do not retain local projection rows',async()=>{
 const ledger=new TurnLatency();ledger.bind({request:async()=>{throw Error('closed');}});
 for(let n=0;n<1000;n++)ledger.ack({id:turn(n),body:'pip'});
 await ledger.tail;assert.equal(ledger.turns.size,0);
});
test('wire schema exposes optional core decision fields without strict-provider rewriting',()=>{
 assert.ok(CONCIERGE_SCHEMA.properties.face_reply);assert.ok(CONCIERGE_SCHEMA.properties.load_context);assert.equal(CONCIERGE_SCHEMA.required,undefined);
});
test('telemetry samples are sent immediately rather than queued behind prior responses',async()=>{
 const calls=[], resolvers=[];const ledger=new TurnLatency();
 ledger.bind({request:command=>{calls.push(command);return new Promise(resolve=>resolvers.push(resolve));}});
 ledger.ack({id:turn(12),body:'pip',timing:{t_submit:Date.now()-100}});
 ledger.stage(turn(12),{prompt_tokens:1});ledger.milestone(turn(12),'submit_to_first_reply_ms');
 assert.equal(calls.length,3);assert.ok(Date.now()-calls[0].submitted_at>=100);
 resolvers.forEach(r=>r({turns:[]}));await ledger.tail;
});
