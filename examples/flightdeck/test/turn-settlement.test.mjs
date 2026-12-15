import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnLatency, acknowledgeTurn } from '../turn-latency.mjs';
import { styles } from '../ui-styles.mjs';
import { harness, fixture, walk, now, setNow } from './ui-harness.mjs';

for(const outcome of ['settled','failed','cancelled'])test('job settlement: '+outcome,()=>{
  const emitted=[], ledger=new TurnLatency({emit:(type,row)=>emitted.push([type,row])});
  for(const [id,body,job] of [['job','h_a','job'],['steer','h_a','job'],['next','h_a','next'],['sibling','h_b','job']]){
    ledger.ack({id,body});ledger.attach(id,job);
  }
  ledger.settleJob('h_a','job',outcome);
  assert.equal(ledger.turns.get('steer').outcome,outcome);
  assert.equal(ledger.turns.get('job').outcome,outcome);
  assert.equal(ledger.turns.get('next').settled_at,undefined);
  assert.equal(ledger.turns.get('sibling').settled_at,undefined);
  assert.equal(ledger.turns.get('steer').submit_to_first_reply_ms,null);
  const count=emitted.length;ledger.settleJob('h_a','job',outcome);assert.equal(emitted.length,count);
});

for(const status of ['done','failed','idle','needs_help','cancelled'])test('terminal report settles steering: '+status,()=>{
  const ledger=new TurnLatency();ledger.ack({id:'steer',body:'h_a'});ledger.attach('steer','job');
  ledger.report('h_a',{correlation_id:'job',args:{status,intent_status:status}});
  assert.ok(Number.isFinite(ledger.turns.get('steer').settled_at));
  assert.equal(ledger.turns.get('steer').submit_to_first_reply_ms,null);
});
function pending(){
  const boot=fixture();boot.status.busy=true;boot.bodies[0].assignment='active';
  boot.chat=[{id:'steer',body:'h_a',role:'user',text:'Use stone',steering:true,at:now}];
  boot.latency=[{id:'steer',body:'h_a',acked_at:now,submitted_at:now-100,submit_to_first_reply_ms:null}];
  const h=harness({boot});h.tick();
  return h;
}
for(const state of ['done','failed','idle','reply'])test('UI stops steering timer after '+state,()=>{
  const h=pending();assert.match(h.$('chat-list').textContent,/Thinking… 100ms/);
  if(state==='idle')h.event('state.update',{status:{body:'h_a',busy:false}});
  else if(state==='reply')h.event('chat.message',{id:'reply',role:'cogent',body:'h_a',text:'Done',at:now+1});
  else h.event('turn.latency',{id:'steer',body:'h_a',acked_at:now,submit_to_first_reply_ms:null,settled_at:now,outcome:state==='failed'?'failed':'settled'});
  h.tick();const text=h.$('chat-list').textContent;
  assert.match(text,state==='failed'?/Received · Failed/:/Received · Steered/);assert.doesNotMatch(text,/Thinking…/);
  setNow(now+900000);h.event('state.update',{status:{body:'h_a',busy:true}});h.tick();
  assert.equal(h.$('chat-list').textContent,text);
});
test('sibling reply and idle do not settle active helper turn',()=>{
  const h=pending();h.event('state.update',{bodies:[{body:'h_a',assignment:'active'},{body:'h_b',assignment:'idle'}]});
  h.event('chat.message',{id:'other',body:'h_b',role:'cogent',text:'Other reply',at:now+1});h.tick();
  assert.match(h.$('chat-list').textContent,/Thinking…/);
});
test('addressed voice receipt rebinds before joining sibling job',()=>{
  const ledger=new TurnLatency(), events=[], sidecar={latency:ledger,emit:(...args)=>events.push(args)};
  ledger.ack({id:'voice',body:'h_a'});
  acknowledgeTurn(sidecar,null,'h_b',{receipt_id:'voice'},'v','unused');ledger.attach('voice','job');
  ledger.settleJob('h_b','job');assert.ok(ledger.turns.get('voice').settled_at);
  assert.equal(events[0][1].body,'h_b');
});
test('job-bound steering ignores unrelated same-body reply',()=>{
  const h=pending();h.event('turn.latency',{id:'steer',body:'h_a',job_id:'job',acked_at:now,submit_to_first_reply_ms:null});
  h.event('chat.message',{id:'unrelated',message_id:'other-job',role:'cogent',body:'h_a',text:'Other job',at:now+1});h.tick();
  assert.match(h.$('chat-list').textContent,/Thinking…/);
  h.event('chat.message',{id:'related',message_id:'job',role:'cogent',body:'h_a',text:'Working',at:now+2});h.tick();
  assert.doesNotMatch(h.$('chat-list').textContent,/Thinking…/);
});
test('evicted latency row still settles on body idle',()=>{
  const h=pending();
  for(let i=0;i<200;i++)h.event('turn.latency',{id:'other'+i,body:'h_b',acked_at:now});
  h.event('state.update',{status:{body:'h_a',busy:false}});h.tick();
  assert.match(h.$('chat-list').textContent,/Received · Steered/);
  assert.doesNotMatch(h.$('chat-list').textContent,/Thinking…/);
});
test('sender and steering pills are nonshrinking nowrap header items',()=>{
  const h=pending(), nodes=walk(h.$('chat-list'));
  assert.ok(nodes.some(n=>n.className==='sender-label' && n.textContent==='You'));
  assert.ok(nodes.some(n=>n.className==='steering-badge' && n.textContent==='steering'));
  assert.match(styles,/\.bubble header \.sender-label,\.bubble header \.steering-badge\s*\{[^}]*white-space:nowrap;flex-shrink:0/);
});
