import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FlightPrimitives} from '../flight-primitives.mjs';
import {runConcierge} from '../fast-concierge.mjs';
import {TurnLatency} from '../turn-latency.mjs';
const turn=n=>n.toString(16).padStart(32,'0');
const answer=()=>({kind:'llm.reply',payload:{reply:{face_reply:{kind:'answer',text:'Hello!'}}}});
function fixture(t){const p=new FlightPrimitives();t.after(()=>p.close());return p;}
test('a revoked generation cannot block its replacement while inference is pending',async t=>{
 const primitives=fixture(t);let release,entered;
 const started=new Promise(r=>entered=r);
 const old=runConcierge({primitives,context:{addressed_body:'pip',primitive_target:'pip:1'},text:'hello',correlation_id:turn(1),dispatch:()=>{entered();return new Promise(r=>release=r);}});
 await started;
 const fresh=await runConcierge({primitives,context:{addressed_body:'pip',primitive_target:'pip:2'},text:'hello again',correlation_id:turn(2),dispatch:answer});
 assert.equal(fresh.decision.face_reply,'Hello!');
 release(answer());await assert.rejects(old,/concierge absent/);
});
test('finished helpers cannot permanently exhaust the bounded core conversation cache',async t=>{
 const primitives=fixture(t);
 for(let n=0;n<40;n++){
  const result=await runConcierge({primitives,context:{addressed_body:`helper-${n}`},text:'hello',correlation_id:turn(n+10),dispatch:answer});
  assert.equal(result.decision.face_reply,'Hello!');
 }
});
test('fractional browser timestamps retain elapsed time in core milestones',async t=>{
 const primitives=fixture(t),ledger=new TurnLatency();ledger.bind(primitives);
 ledger.ack({id:turn(100),body:'pip',timing:{t_submit:Date.now()-100.5}});
 await ledger.tail;
 assert.ok(ledger.snapshot()[0].submit_to_ack_ms>=100);
 await ledger.milestone(turn(100),'submit_to_first_reply_ms');
 assert.ok(ledger.snapshot()[0].submit_to_first_reply_ms>=100);
});
