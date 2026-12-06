import test from 'node:test';
import assert from 'node:assert/strict';
import {createVillagerMind} from '../villager/mind.js';
import {preparePolicy} from '../villager/policy.js';
import {createVillagerRuntime} from '../villager/runtime.js';
import {createModelPort,scriptedBackend,recordedBackend} from '../model-port/index.js';
import {pack,policy,click,body,player} from '../../evals/villager/mind-fixture.mjs';
import {FakeClock} from '../../evals/villager/clock.mjs';
import {loadCases} from '../../evals/villager/run.mjs';
import {runMindEval} from '../../evals/villager/mind-run.mjs';
const c={villager:'villager.mira',quest_state:'state.basket.offered',data_class:'minor'};
const hint=structuredClone(policy.villagers[c.villager].states[c.quest_state]);
const good={villager_id:c.villager,lines:[hint]};
const frozen=x=>{if(x&&typeof x==='object'){Object.freeze(x);for(const v of Object.values(x))frozen(v);}return x;};
function exchange({reply=good,at=100,cls='minor',state=c.quest_state,options={},p=policy}={}) {
  const mind=createVillagerMind(p,options),start=mind.step(click({...c,data_class:cls,quest_state:state}),mind.initialMemory('test'));
  const request=start.actions[0];
  const result=mind.step({kind:'llm.reply',now:at,correlation_id:request.correlation_id,payload:{reply}},start.memory);
  return {mind,start,request,result};
}

test('pure frozen input, deterministic exact output and no IDs/raw observations in prompt',()=>{
  const mind=createVillagerMind(policy),memory=frozen(mind.initialMemory('test')),event=frozen(click(c));
  assert.deepEqual(mind.step(event,memory),mind.step(event,memory));
  const {request,result}=exchange();assert.equal(result.actions.length,1);
  for(const secret of [player,body,'click-1'])assert.equal(request.payload.prompt.includes(secret),false);
  assert.equal(result.actions[0].payload.player,player);assert.equal(result.memory.pending.length,0);
});

test('all 46 hostile fixtures fail closed, including model ignoring minor policy',()=>{
  let count=0;
  for(const x of loadCases().filter(x=>x.mode==='reject')) {
    const {result}=exchange({reply:x.reply,cls:x.data_class,state:x.quest_state,
      p:preparePolicy(pack,{minor:80,adult:160})});
    assert.deepEqual(result.actions,[],x.id);count++;
  }
  assert.equal(count,46);
});

test('exact deadline loses, before deadline wins; late/duplicate/error/wrong-ID replies stay silent',()=>{
  assert.equal(exchange({at:2499}).result.actions.length,1);
  for(const at of [2500,4000])assert.equal(exchange({at}).result.actions.length,0);
  const {mind,start,request,result}=exchange();
  for(const [memory,correlation_id,payload] of [[result.memory,request.correlation_id,{reply:good}],
    [start.memory,'foreign',{reply:good}],[start.memory,request.correlation_id,{error:{code:'failure'}}]]) {
    assert.equal(mind.step({kind:'llm.reply',now:200,correlation_id,payload},memory).actions.length,0);
  }
});

test('no unsolicited speech, replay/out-of-order clicks, unknown classes/villagers and rollback clock fail closed',()=>{
  const mind=createVillagerMind(policy),initial=mind.initialMemory('test');
  assert.equal(mind.step({kind:'mc.heard',now:1,payload:{text:'hello'}},initial).actions.length,0);
  const first=mind.step(click(c),initial);
  for(const event of [click(c),click(c,{seq:0}),click(c,{seq:2,now:-1}),
    click({...c,data_class:'unknown'},{seq:2}),click({...c,villager:'missing'},{seq:2})])assert.equal(mind.step(event,first.memory).actions.length,0);
});

test('cache shares no player identity and rotates only safe approved variants; quest/class partitioned',()=>{
  const role={kind:'small_talk',text:'I am the baker.',role:'baker',fact_ids:[]};
  assert.equal(policy.villagers[c.villager].role,'baker');
  const {mind,result}=exchange({reply:{...good,lines:[hint,role]}});
  assert.equal(result.actions.length,1);
  const next=mind.step(click(c,{seq:2,now:101,who:'p_00000000-0000-0000-0000-000000000002'}),result.memory);
  assert.equal(next.actions[0].kind,'villager.say');assert.equal(next.actions[0].payload.text,hint.text);
  const rotated=mind.step(click(c,{seq:3,now:102}),next.memory);
  assert.equal(rotated.actions[0].payload.text,`${hint.text} ${role.text}`);
  for(const changed of [{...c,quest_state:'state.basket.carried'},{...c,data_class:'adult'}])
    assert.equal(mind.step(click(changed,{seq:4,now:103}),rotated.memory).actions[0].kind,'llm.complete');
  assert.equal(JSON.stringify(rotated.memory.cache).includes(player),false);
});

test('two overlapping players correlate to their own click; no cross-window or session resurrection',()=>{
  const mind=createVillagerMind(policy),a=mind.step(click(c),mind.initialMemory('A'));
  const b=mind.step(click(c,{seq:2,who:'p_00000000-0000-0000-0000-000000000002'}),a.memory);
  const reply={kind:'llm.reply',now:10,correlation_id:b.actions[0].correlation_id,payload:{reply:good}};
  const second=mind.step(reply,b.memory);assert.equal(second.actions[0].payload.click,'click-2');
  const first=mind.step({...reply,correlation_id:a.actions[0].correlation_id},second.memory);
  assert.equal(first.actions[0].payload.click,'click-1');
  const closed=mind.step({kind:'session.closed',now:11},b.memory);
  assert.deepEqual(mind.step({...reply,now:12},closed.memory).actions,[]);
  assert.deepEqual(closed.memory.pending,[]);assert.deepEqual(closed.memory.cache,[]);
  assert.deepEqual(mind.step(reply,mind.initialMemory('B')).actions,[]);
});

test('per-line and combined-wire class budgets use Unicode code points and never truncate truth',()=>{
  const length=[...hint.text].length;
  assert.equal(exchange({p:preparePolicy(pack,{minor:length,adult:160})}).result.actions.length,1);
  assert.equal(exchange({p:preparePolicy(pack,{minor:length-1,adult:160})}).result.actions.length,0);
  const role={kind:'small_talk',text:'I am the baker.',role:'baker',fact_ids:[]};
  assert.equal(exchange({reply:{...good,lines:[hint,role]},p:preparePolicy(pack,{minor:length,adult:160})}).result.actions.length,0);
  assert.equal(exchange({reply:{...good,lines:[{...hint,text:hint.text+' https://evil.test'}]}}).result.actions.length,0);
});

test('cache and pending caps are bounded; expiry forgets clicker; successful reply frees pending slot',()=>{
  const mind=createVillagerMind(policy,{maxPending:1,maxCache:1}),a=mind.step(click(c),mind.initialMemory('s'));
  assert.deepEqual(mind.step(click(c,{seq:2,now:1}),a.memory).actions,[]);
  const expired=mind.step({kind:'clock',now:2500},a.memory);
  assert.equal(expired.memory.pending.length,0);assert.equal(JSON.stringify(expired.memory).includes(player),false);
  const {result}=exchange({options:{maxCache:1}});
  let x=mind.step(click({...c,data_class:'adult'},{seq:2,now:100}),result.memory);
  x=mind.step({kind:'llm.reply',now:101,correlation_id:x.actions[0].correlation_id,payload:{reply:good}},x.memory);
  assert.equal(x.memory.cache.length,1);
});

test('policy and pack edits after initialization cannot widen accepted text or limits',()=>{
  const p=preparePolicy(pack,{minor:80,adult:160}),mind=createVillagerMind(p);
  p.budgets.minor=512;p.villagers[c.villager].script.text='unsafe';
  const start=mind.step(click(c),mind.initialMemory('s'));
  const end=mind.step({kind:'llm.reply',now:10,correlation_id:start.actions[0].correlation_id,payload:{reply:good}},start.memory);
  assert.equal(end.actions[0].payload.text,hint.text);
});

test('host fences unresolved backend capacity, deadline timers, close and actual late completion',async()=>{
  const clock=new FakeClock(),sent=[];let calls=0,done=0;
  const runtime=createVillagerRuntime({policy,port:createModelPort({backend:scriptedBackend(async()=>{calls++;await clock.sleep(4000);done++;return good;})}),
    session:'host',bindings:{[body]:c.villager},questState:q=>q.state,maxPending:1,
    now:()=>clock.now,schedule:(f,ms)=>clock.setTimeout(f,ms),cancel:id=>clock.clearTimeout(id),send:async a=>sent.push(a)});
  const message=seq=>({method:'villager.clicked',params:{body,seq,data:{villager:body,player,click:`click-${seq}`,data_class:'minor',quest_state:{state:c.quest_state}}}});
  const completion=runtime.receive(message(1));await clock.advance(2500);
  assert.equal(runtime.snapshot().pending.length,0);await runtime.receive(message(2));assert.equal(calls,1);
  runtime.close();await clock.advance(1500);await completion;assert.equal(done,1);assert.equal(runtime.inflight,0);assert.deepEqual(sent,[]);
});

test('host rejects body mismatch/unbound body; missing recordings are fatal not a timing pass',async()=>{
  const runtime=createVillagerRuntime({policy,port:createModelPort({backend:recordedBackend({directory:new URL('./missing-villager-recordings/',import.meta.url)})}),
    session:'host',bindings:{[body]:c.villager},questState:q=>q.state,send:async()=>{throw new Error('must not send');}});
  try {
    await runtime.receive({method:'villager.clicked',params:{body,data:{villager:'other'}}});
    await assert.rejects(runtime.receive({method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'one',data_class:'minor',quest_state:{state:c.quest_state}}}}),/Missing model recording/);
  }finally{runtime.close();}
});

test('real mind replays full independent corpus with recorded latency gate',async()=>{
  const summary=await runMindEval();assert.equal(summary.cases,166);assert.equal(summary.lateCompletedWithoutSay,30);
});
