import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCrowdMind} from '../villager/crowd.js';
import {createCrowdRuntime} from '../villager/crowd-runtime.js';
import {createModelPort,recordedBackend,scriptedBackend} from '../model-port/index.js';
import {policy,body,player,click} from '../../evals/villager/mind-fixture.mjs';
import {FakeClock} from '../../evals/villager/clock.mjs';
const other='h_second', c={villager:'villager.mira',quest_state:'state.basket.offered',data_class:'minor'};
const bindings={[body]:c.villager,[other]:c.villager};
const good={villager_id:c.villager,lines:[policy.villagers[c.villager].states[c.quest_state]]};
const reply=(a,now=100,payload={reply:good})=>({kind:'llm.reply',correlation_id:a.correlation_id,now,payload});
const message=(seq=1,b=body,who=player)=>({method:'villager.clicked',params:{body:b,seq,
  data:{villager:b,player:who,click:`click-${seq}`,data_class:'minor',quest_state:{state:c.quest_state}}}});
const options={bindings,quietMs:5000};
function setup(extra={}) {const mind=createCrowdMind(policy,{...options,...extra});return {mind,initial:mind.initialMemory('town')};}
function runtime(backend,extra={}) {
  const clock=new FakeClock(),sent=[];
  const host=createCrowdRuntime({policy,bindings,session:'town',questState:q=>q.state,
    port:createModelPort({backend}),send:a=>{sent.push(structuredClone(a));return Promise.resolve();},
    now:()=>clock.now,schedule:(f,ms)=>clock.setTimeout(f,ms),cancel:id=>clock.clearTimeout(id),...extra});
  return {host,clock,sent};
}

test('collective of one and town roster; click leases only one NPC without moving/speaking for the crowd',()=>{
  for(const map of [bindings,{[body]:c.villager}]) {
    const {mind,initial}=setup({bindings:map});
    assert.ok(mind.roster(initial).every(x=>x.mode==='crowd'));
    const first=mind.step(click(c),initial);
    assert.equal(first.actions.length,1);assert.equal(first.actions[0].kind,'llm.complete');
    assert.equal(mind.roster(first.memory).find(x=>x.body===body).mode,'individual');
    if(map[other])assert.equal(mind.roster(first.memory).find(x=>x.body===other).mode,'crowd');
    assert.deepEqual(mind.step({kind:'clock',now:4999},first.memory).actions,[]);
    const back=mind.step({kind:'clock',now:5000},first.memory);
    assert.ok(mind.roster(back.memory).every(x=>x.mode==='crowd'));
    assert.deepEqual(back.memory.focused,[]);
  }
});

test('frozen input is deterministic; roster is identity-free and cannot mutate the binding snapshot',()=>{
  const map=structuredClone(bindings),{mind,initial}=setup({bindings:map});delete map[body];
  const event=click(c);Object.freeze(event.payload);Object.freeze(event);Object.freeze(initial.focused);Object.freeze(initial);
  const a=mind.step(event,initial);assert.deepEqual(a,mind.step(event,initial));
  const roster=mind.roster(a.memory);roster[0].body='evil';
  assert.equal(mind.roster(a.memory)[0].body,body);
  for(const id of [player,'click-1'])assert.equal(JSON.stringify([roster,a.actions]).includes(id),false);
});

test('invalid/duplicate/foreign clicks cannot acquire or refresh focus',()=>{
  const {mind,initial}=setup(),a=mind.step(click(c),initial);
  for(const event of [click(c,{seq:1,now:4000}),click({...c,data_class:'unknown'},{seq:2,now:4000}),
    {...click(c,{seq:2,now:4000}),payload:{...click(c).payload,body:'h_foreign'}},
    click({...c,villager:'villager.unknown'},{seq:2,now:4000}),click(c,{seq:2,now:-1})]) {
    const r=mind.step(event,a.memory);assert.deepEqual(r.actions,[]);assert.equal(r.memory.focused[0].until,5000);
  }
  const invalid=mind.step(click({...c,data_class:'unknown'}),initial);
  assert.deepEqual(invalid.memory.focused,[]);assert.equal(invalid.memory.generation,0);
});

test('click response before deadline wins; exact deadline, hostile/error replies and session close stay silent',()=>{
  const {mind,initial}=setup(),a=mind.step(click(c),initial);
  assert.equal(mind.step(reply(a.actions[0],2499),a.memory).actions[0].payload.player,player);
  for(const at of [2500,5000,9000])assert.deepEqual(mind.step(reply(a.actions[0],at),a.memory).actions,[]);
  for(const payload of [{error:{code:'bad'}},{reply:{...good,lines:[{text:'unsafe'}]}}])
    assert.deepEqual(mind.step(reply(a.actions[0],100,payload),a.memory).actions,[]);
  const closed=mind.step({kind:'session.closed',now:20},a.memory);
  assert.deepEqual(closed.memory.focused,[]);
  assert.deepEqual(mind.step(reply(a.actions[0]),closed.memory).actions,[]);
});

test('overlapping body/player replies retain original routing; later focus generation rejects old completions',()=>{
  const {mind,initial}=setup();let a=mind.step(click(c),initial);
  const b=mind.step({...click(c,{seq:2,who:'p_second'}),payload:{...click(c,{seq:2,who:'p_second'}).payload,body:other}},a.memory);
  const second=mind.step(reply(b.actions[0]),b.memory);
  assert.equal(second.actions[0].body,other);assert.equal(second.actions[0].payload.player,'p_second');
  const first=mind.step(reply(a.actions[0],101),second.memory);
  assert.equal(first.actions[0].body,body);assert.equal(first.actions[0].payload.player,player);
  a=mind.step({kind:'clock',now:5000},first.memory);
  const fresh=mind.step(click(c,{seq:3,now:5001}),a.memory);
  assert.notEqual(fresh.actions[0].correlation_id,b.actions[0].correlation_id);
  assert.deepEqual(mind.step(reply(b.actions[0],5002),fresh.memory).actions,[]);
  assert.equal(fresh.memory.focused[0].memory.cache.length,0);
});

test('bounded focus/pending state; cache hit refreshes quiet period but carries nothing back to crowd',()=>{
  const {mind,initial}=setup({maxFocused:1,maxPending:1});
  const a=mind.step(click(c),initial);
  const blocked=mind.step({...click(c,{seq:2}),payload:{...click(c).payload,body:other}},a.memory);
  assert.deepEqual(blocked.actions,[]);assert.equal(blocked.memory.focused.length,1);
  const overloaded=mind.step(click(c,{seq:2,now:10}),a.memory);
  assert.deepEqual(overloaded.actions,[]);assert.equal(overloaded.memory.focused[0].until,5000);
  const answered=mind.step(reply(a.actions[0]),a.memory);
  const cached=mind.step(click(c,{seq:3,now:1000,who:'p_second'}),answered.memory);
  assert.equal(cached.actions[0].kind,'villager.say');assert.equal(cached.memory.focused[0].until,6000);
  const back=mind.step({kind:'clock',now:6000},cached.memory);
  assert.equal(JSON.stringify(back.memory).includes('p_second'),false);assert.deepEqual(back.memory.focused,[]);
});

test('host recorded-port answer at 2000ms, handback at 5000ms and post-handback private files contain no clicker',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'crowd-handoff-'));
  const recording=recordedBackend({directory:new URL('../../evals/villager/mind-recordings/',import.meta.url)});
  let clock,calls=0,ready;
  let loaded=new Promise(resolve=>{ready=resolve;});
  const r=runtime({complete:async request=>{calls++;const answer=await recording.complete(request);const wait=clock.sleep(2000);ready();await wait;return answer;}});
  clock=r.clock;
  try {
    const promise=r.host.receive(message());await loaded;await clock.advance(2000);await promise;
    assert.equal(calls,1);assert.equal(r.sent.length,1);assert.equal(r.sent[0].payload.player,player);
    assert.ok(clock.now<2500);r.sent.length=0; // test transport observation, not retained mind state
    await clock.advance(3000);assert.ok(r.host.roster().every(x=>x.mode==='crowd'));
    // Serialize the COMPLETE crowd + all individual memory, as a host checkpoint
    // would. The runtime itself creates no files and never exports click inputs.
    const snapshot=r.host.snapshot();assert.deepEqual(snapshot.focused,[]);
    await writeFile(join(directory,'mind.json'),JSON.stringify(snapshot));
    await writeFile(join(directory,'roster.json'),JSON.stringify(r.host.roster()));
    for(const name of await readdir(directory)) {
      const text=await readFile(join(directory,name),'utf8');
      for(const marker of [player,'click-1','state.basket.offered','minor'])assert.equal(text.includes(marker),false,name);
    }
    loaded=new Promise(resolve=>{ready=resolve;});
    const again=r.host.receive(message(2));await loaded;await clock.advance(2000);await again;assert.equal(calls,2); // new individual, no carried cache
  } finally {r.host.close();await rm(directory,{recursive:true,force:true});}
});

test('hung backend deadline erases routing, handback runs without waiting and capacity remains bounded',async()=>{
  let finish;const r=runtime(scriptedBackend(()=>new Promise(resolve=>{finish=resolve;})),{maxPending:1});
  const p=r.host.receive(message());await r.clock.advance(0);
  await r.clock.advance(2500);assert.equal(r.host.snapshot().focused[0].memory.pending.length,0);
  assert.equal(JSON.stringify(r.host.snapshot()).includes(player),false);
  await r.clock.advance(2500);assert.deepEqual(r.host.snapshot().focused,[]);
  // Legacy RegExp statics are realm-global observable storage, too. A successful
  // validation regex must not retain clicker identity after routing is erased.
  assert.equal(RegExp.input.includes(player),false,'clicker retained in RegExp.input');
  await r.host.receive(message(2));assert.equal(r.host.inflight,1);
  finish(good);await p;assert.equal(r.sent.length,0);assert.equal(r.host.inflight,0);r.host.close();
});

test('hung backend handback does not retain the clicker through legacy RegExp statics',async()=>{
  const who='p_private_legacy_static_marker';
  let finish;
  const r=runtime(scriptedBackend(()=>good),{maxPending:1,port:{dispatch:()=>new Promise(resolve=>{finish=resolve;})}});
  const pending=r.host.receive(message(1,body,who));
  await r.clock.advance(5000);
  const retained=RegExp.input;
  assert.equal(retained.includes(who),false,'clicker retained in RegExp.input');
  assert.deepEqual(r.host.snapshot().focused,[]);
  assert.equal(r.host.inflight,1);
  finish(good);await pending;r.host.close();
});

test('missing recording fails loudly, closes every focus and cannot be mistaken for fallback success',async()=>{
  const r=runtime(recordedBackend({directory:new URL('./missing-crowd-recordings/',import.meta.url)}));
  await assert.rejects(r.host.receive(message()),/Missing model recording/);
  assert.equal(r.host.snapshot().closed,true);assert.deepEqual(r.host.snapshot().focused,[]);assert.deepEqual(r.sent,[]);
  for(const send of [()=>{throw new Error('send failed');},()=>Promise.reject(new Error('send failed'))]) {
    const failed=runtime(scriptedBackend(()=>good),{send});
    await assert.rejects(failed.host.receive(message()),/send failed/);
    assert.equal(failed.host.snapshot().closed,true);assert.deepEqual(failed.host.snapshot().focused,[]);
  }
});

test('late queued model dispatch and close cannot resurrect focus or emit speech',async()=>{
  let calls=0;const r=runtime(scriptedBackend(()=>{calls++;return good;}));
  const p=r.host.receive(message());r.host.close();await p;
  assert.equal(calls,0);assert.deepEqual(r.sent,[]);assert.deepEqual(r.host.snapshot().focused,[]);
});

test('host rejects body mismatch/unbound body, enforces sequence and isolates two bodies',async()=>{
  const r=runtime(scriptedBackend(()=>good));
  const wrong=message();wrong.params.data.villager=other;
  await r.host.receive(wrong);await r.host.receive(message(1,'h_foreign'));assert.deepEqual(r.host.snapshot().focused,[]);
  await Promise.all([r.host.receive(message(1)),r.host.receive(message(2,other,'p_second'))]);
  assert.equal(r.sent.length,2);await r.host.receive(message(2));assert.equal(r.sent.length,2);
  await r.clock.advance(5000);assert.deepEqual(r.host.snapshot().focused,[]);r.host.close();
});

test('receipt time includes slow quest projection; expired clicks never call model and partial budget is not renewed',async()=>{
  let calls=0;
  const expired=runtime(scriptedBackend(()=>{calls++;return good;}),{
    questState:q=>{expired.clock.now=3000;return q.state;}});
  await expired.host.receive(message());
  assert.equal(calls,0);assert.deepEqual(expired.sent,[]);
  assert.equal(JSON.stringify(expired.host.snapshot()).includes(player),false);
  assert.equal(expired.host.snapshot().focused[0].until,5000);
  await expired.clock.advance(2000);assert.deepEqual(expired.host.snapshot().focused,[]);expired.host.close();
  for(const delay of [499,500]) {
    let clock;
    const r=runtime(scriptedBackend(async()=>{await clock.sleep(delay);return good;}),{
      questState:q=>{clock.now=2000;return q.state;}});
    clock=r.clock;
    const pending=r.host.receive(message());await clock.advance(delay);await pending;
    assert.equal(r.sent.length,delay===499?1:0);
    if(r.sent.length)assert.equal(r.sent[0].until,2500);
    assert.equal(r.host.snapshot().focused[0].until,5000);r.host.close();
  }
});

test('invalid host configuration fails before allocating any focus',()=>{
  for(const extra of [{quietMs:2499},{maxFocused:0},{bindings:{}},{bindings:{bad:c.villager}},
    {bindings:{[body]:'unknown'}},{deadlineMs:0}])assert.throws(()=>setup(extra),TypeError);
});
