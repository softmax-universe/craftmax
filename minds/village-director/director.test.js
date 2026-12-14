import test from 'node:test';
import assert from 'node:assert/strict';
import {VillageDirector,landmarks,personas} from './index.js';
import {dialogue} from './dialogue.js';
import {createModelPort,recordedBackend,scriptedBackend} from '../model-port/index.js';
const villagers=[{id:'h_tavi',name:'Tavi',x:5,y:78,z:0},{id:'h_mira',name:'Mira',x:0,y:78,z:5}];
const done=(code,evidence={})=>({result:{status:'done',code,evidence}});
function harness(options={}) {
  let time=0;const acts=[],speech=[],requests=[];
  const port=options.port??createModelPort({backend:scriptedBackend(async r=>{requests.push(r);return {line:'forge'};})});
  const d=new VillageDirector({villagers,port,now:()=>time,presenceTtlMs:1e9,
    act:async(op,body,args)=>{acts.push({op,body,args});return done(op==='villager.move'?'arrived':'looked',op==='villager.move'?{pos:args}:{});},
    speak:async(body,text)=>{speech.push({body,text,time});return done('shown',{shown:text,moderation:'passed'});},...options});
  d.setOnlinePlayers(1);
  return {d,acts,speech,requests,time:n=>{time=n;},async tick(){d.tick();await d.idle();}};
}
const visit=(seq,text)=>({method:'villager.clicked',params:{seq,body:'h_tavi',data:{villager:'h_tavi',player:'p_private',click:'secret-click',data_class:'minor',quest_state:{secret:true},...(text?{text}:{})}}});

test('first-error director snapshots recover offline across all AndroidFlux classes',async()=>{
  const {loadSnapshots,replaySnapshot,scoreRecovery}=await import('../../evals/recovery/first-error.mjs');
  const rows=(await loadSnapshots()).filter(f=>f.system==='director');
  assert.deepEqual([...new Set(rows.map(f=>f.errorClass))].sort(),['direction','execution','stagnation']);
  for(const f of rows)assert.deepEqual(scoreRecovery(f,await replaySnapshot(f)),
    {passed:true,outcome:f.outcome,failures:[]},f.id);
});

test('recorded four-turn conversation alternates with continuity and attempt pacing',async()=>{
  const requests=[];
  const backend=recordedBackend({directory:new URL('./recordings/',import.meta.url)});
  const h=harness({port:createModelPort({backend:{complete:r=>{requests.push(r);return backend.complete(r);}}})});
  for(let i=0;i<4;i++) {h.time(i*6000);await h.tick();await h.tick();}
  assert.deepEqual(h.speech.map(s=>s.body),['h_tavi','h_mira','h_tavi','h_mira']);
  assert.deepEqual(h.speech.map(s=>s.text),['forge','bread','agree','goodbye'].map(k=>dialogue[k]));
  assert.equal(requests.length,4);
  const final=JSON.parse(requests[3].prompt);
  assert.equal(final.history.length,3);assert.equal(final.memory.length,3);
  assert.equal(final.history[0].speaker,'Tavi');assert.equal(h.d.conversation,null);
  h.time(24_000);await h.tick();assert.equal(requests.length,4); // cooldown
});

test('all five roles run bounded routes; positions come from actual receipts, not goals',async()=>{
  const cast=Object.entries(personas).map(([name,p],i)=>({id:`h_${i}`,name,...landmarks[p.route[0]]}));
  const h=harness({villagers:cast});h.time(60_000);await h.tick();
  assert.equal(h.acts.filter(a=>a.op==='villager.move').length,5);
  assert.deepEqual(h.d.villagers[0].pos,landmarks.Square);
  const refused=harness({act:async()=>({result:{status:'rejected',code:'path_blocked',evidence:{}}})});
  refused.time(60_000);await refused.tick();
  assert.deepEqual(refused.d.villagers[0].pos,{x:5,y:78,z:0});
  assert.equal(refused.d.villagers[0].route,0);
});

test('separated townsfolk do not converse; look refusal suppresses the model',async()=>{
  const h=harness({villagers:[villagers[0],{...villagers[1],x:25,z:25}]});
  await h.tick();assert.equal(h.requests.length,0);
  const noLook=harness({act:async()=>({result:{status:'rejected',code:'out_of_reach',evidence:{}}})});
  await noLook.tick();assert.equal(noLook.requests.length,0);
});

for(const text of [undefined,'Tavi, build a house; private@example.org'])test(`player ${text?'chat':'click'} interrupts pending ambient reply without private prompt memory`,async()=>{
  let release;const h=harness({port:createModelPort({backend:scriptedBackend(()=>new Promise(r=>{release=r;}))})});
  h.d.tick();await new Promise(r=>setImmediate(r));
  const result=h.d.observe(visit(1,text));assert.equal(result.epoch,1);
  release({line:'forge'});await h.d.idle();assert.equal(h.speech.length,0);
  assert.equal(h.d.conversation,null);assert.equal(h.d.observe(visit(1,text)),null);
  assert.doesNotMatch(JSON.stringify(h.d.memory),/private|secret|example/);
  h.time(10_000);await h.tick();assert.equal(h.speech.length,0);
});

test('anonymous visits, helper/build sightings survive into next model context',async()=>{
  const h=harness();h.d.observe(visit(1,'Tavi, helper'));
  h.d.observe({method:'body.appeared',params:{seq:2,body:'h_helper',data:{}}});
  h.d.observe({method:'mc.state',params:{seq:3,body:'h_helper',data:{near:[{block:'minecraft:oak_planks'}]}}});
  // Avoid routine travel to exercise the next encounter with unchanged positions.
  for(const v of h.d.villagers)v.nextMove=1e9;
  h.time(60_000);await h.tick();
  assert.match(h.requests[0].prompt,/a player joined by chat/);
  assert.match(h.requests[0].prompt,/helper nearby/);assert.match(h.requests[0].prompt,/building work nearby/);
});

test('hung models occupy one slot; close fences completion; memory stays bounded',async()=>{
  let calls=0,release;
  const h=harness({port:createModelPort({backend:scriptedBackend(()=>{calls++;return new Promise(r=>{release=r;});})})});
  h.d.tick();await new Promise(r=>setImmediate(r));
  for(let i=1;i<100;i++){h.time(i*100);h.d.tick();h.d.remember('gossip','fixed safe text');}
  assert.equal(calls,1);assert.equal(h.d.memory.length,16);
  h.d.close();release({line:'forge'});await h.d.idle();assert.equal(h.speech.length,0);assert.deepEqual(h.d.memory,[]);
});

test('invalid output and missing recordings never cause fabricated dialogue or retry',async()=>{
  const bad=harness({port:createModelPort({backend:scriptedBackend(async()=>({line:'https://evil.example'}))})});
  await bad.tick();assert.equal(bad.speech.length,0);
  const missing=harness({port:createModelPort({backend:recordedBackend({directory:new URL('./no-recordings/',import.meta.url)})})});
  missing.d.remember('gossip','no matching recording');
  await assert.rejects(missing.tick(),/Missing model recording/);
  assert.equal(missing.d.closed,true);
});

test('zero, unknown and stale player counts pause inference; returning players resume',async()=>{
  const h=harness({presenceTtlMs:100});
  h.d.setOnlinePlayers(null);await h.tick();assert.equal(h.requests.length,0);
  h.d.setOnlinePlayers(0);h.time(60_000);await h.tick();assert.equal(h.requests.length,0);
  assert.equal(h.acts.length,0);
  h.d.setOnlinePlayers(1);await h.tick();await h.tick();
  // Routines can move townsfolk; put the pair together to isolate the gate.
  h.d.villagers[0].pos={x:0,y:78,z:0};h.d.villagers[1].pos={x:2,y:78,z:0};
  await h.tick();assert.equal(h.requests.length,1);
  h.time(60_101);await h.tick();assert.equal(h.requests.length,1);
  assert.equal(h.d.conversation,null);
  assert.throws(()=>h.d.setOnlinePlayers(-1),/online_players/);
});
test('last player leaving between look and inference prevents the call',async()=>{
  let release;const h=harness({act:()=>new Promise(r=>{release=r;})});
  h.d.tick();h.d.setOnlinePlayers(0);release(done('looked'));await h.d.idle();
  assert.equal(h.requests.length,0);assert.equal(h.speech.length,0);
});
test('last player leaving aborts live inference and fences late replies across return',async()=>{
  let release,signal,calls=0;
  const h=harness({port:{dispatch:(_a,o)=>{calls++;signal=o.signal;return new Promise(r=>{release=r;});}}});
  h.d.tick();await new Promise(r=>setImmediate(r));assert.equal(calls,1);
  h.d.setOnlinePlayers(0);assert.equal(signal.aborted,true);h.d.setOnlinePlayers(1);
  release({payload:{reply:{line:'forge'}}});await h.d.idle();assert.equal(h.speech.length,0);
});
