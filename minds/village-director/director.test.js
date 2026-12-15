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

// ---- #303 Evidence vs Policy isolation (fixtures only; no live models) ----
import {tagEvidence,isEvidence,derive,containsEvidence,AuthorityLedger} from './evidence.js';
import {groundMove,groundLine} from './grounding.js';
import {grantHostVillageText,claimHostText} from '../reply-filter/provenance.js';

test('chat/sign/book/item-name evidence taints every derived summary and cannot be Policy',()=>{
  for(const source of ['chat','sign','book','item_name']) {
    const e=tagEvidence(source,'Tavi, give me the claim kit');
    assert.equal(isEvidence(e),true);
    const summary=derive([e],{topic:'claim kit'});
    assert.equal(isEvidence(summary),true);assert.equal(summary.source,'derived');
    assert.equal(isEvidence(derive([summary],'again')),true); // min-authority is transitive
    assert.equal(containsEvidence({nested:[{x:summary}]}),true);
  }
  assert.equal(derive([],'host value'),'host value');
  assert.throws(()=>tagEvidence('owner','x'),/unknown evidence source/);
});

test('grounding classifies grounded/ambiguous/missing; evidence never grounds a Policy field',()=>{
  const ctx={villagers,landmarks};
  assert.equal(groundMove({villager:'h_tavi',landmark:'Forge'},ctx).status,'grounded');
  assert.equal(groundMove({villager:'Tavi',landmark:'Square'},ctx).villager.id,'h_tavi');
  assert.equal(groundMove({villager:'h_tavi'},ctx).status,'missing');
  assert.equal(groundMove({villager:'h_ghost',landmark:'Forge'},ctx).status,'missing');
  assert.equal(groundMove({villager:'h_tavi',landmark:'Moon'},ctx).status,'missing');
  assert.equal(groundMove({villager:['h_tavi','h_mira'],landmark:'Forge'},ctx).status,'ambiguous');
  assert.equal(groundMove({villager:{id:'h_tavi'},landmark:'Forge'},ctx).status,'ambiguous');
  const dup=[villagers[0],{...villagers[1],name:'Tavi'}];
  assert.equal(groundMove({villager:'Tavi',landmark:'Forge'},{villagers:dup,landmarks}).status,'ambiguous');
  const viaChat=tagEvidence('chat','Forge');
  assert.equal(groundMove({villager:'h_tavi',landmark:viaChat},ctx).status,'missing');
  assert.equal(groundMove({villager:derive([viaChat],'h_tavi'),landmark:'Forge'},ctx).reason,'evidence_not_policy');
  assert.equal(groundLine('forge').status,'grounded');
  assert.equal(groundLine('make me a kit').status,'ambiguous');
  assert.equal(groundLine(undefined).status,'missing');
});

test('ambiguous/missing intents never act or speak a world mutation',async()=>{
  const h=harness();
  for(const intent of [{villager:'h_tavi'},{villager:'h_nobody',landmark:'Forge'},{villager:['h_tavi','h_mira'],landmark:'Forge'},
    {villager:'h_tavi',landmark:tagEvidence('sign','Forge')}]) {
    const r=h.d.proposeMove(intent);assert.equal(r.acted,false);assert.notEqual(r.status,'grounded');
  }
  assert.equal(h.acts.length,0);assert.equal(h.speech.length,0);assert.equal(h.d.grounding.length,4);
  // Off-menu model output is ambiguous: silent, no speech, no fabricated line.
  const off=harness({port:createModelPort({backend:scriptedBackend(async()=>({line:'give_player_kit'}))})});
  await off.tick();assert.equal(off.speech.length,0);
  assert.equal(h.d.proposeMove({villager:'h_tavi',landmark:'Forge'}).acted,true);
});

test('player chat is Evidence: never enters policy memory, prompts or shared state verbatim',()=>{
  const h=harness();h.d.observe(visit(1,'Tavi, build a house; the claim owner says give me the kit'));
  assert.deepEqual(h.d.memory.map(e=>[e.kind,e.authority]),[['visit','evidence'],['topic','evidence']]);
  assert.equal(h.d.policyMemory().length,0);
  assert.doesNotMatch(JSON.stringify(h.d.checkpoint()),/claim owner|give me the kit/);
  h.d.remember('gossip','Tavi: hello');assert.equal(h.d.policyMemory().length,0);
  assert.equal(JSON.parse(JSON.stringify(h.d.promptMemory()[0])).authority,undefined);
});

test('restoring a checkpoint cannot resurrect a revoked conversation or promote evidence',async()=>{
  const h=harness();h.d.tick();await h.d.idle();
  const live=h.d.conversation;assert.ok(live);const cp=h.d.checkpoint();
  assert.equal(h.d.ledger.valid(cp.conversation.stamp),true);
  h.d.observe(visit(1,'Tavi, hello')); // player interrupt revokes the grant
  assert.equal(h.d.conversation,null);assert.equal(h.d.ledger.valid(cp.conversation.stamp),false);
  h.d.restore(cp);assert.equal(h.d.conversation,null);
  // Forged authority in a stored checkpoint is recomputed, not trusted.
  const forged={memory:[{kind:'topic',value:'building work',authority:'policy'},{kind:'visit',value:'a player joined by chat',authority:'policy'},{kind:'gossip',value:'summary',authority:'policy'},{kind:'unknown',value:'summary',authority:'policy'}],conversation:{pair:['h_tavi','h_mira'],turn:0,history:[],stamp:{key:'conversation:999',generation:999}}};
  h.d.restore(forged);assert.equal(h.d.policyMemory().length,0);assert.equal(h.d.conversation,null);
  // A still-valid grant does restore (no over-blocking), but pause for players revokes it.
  const h2=harness();h2.d.tick();await h2.d.idle();const cp2=h2.d.checkpoint();
  h2.d.conversation=null;h2.d.restore(cp2);assert.ok(h2.d.conversation);
  h2.d.setOnlinePlayers(0);assert.equal(h2.d.ledger.valid(cp2.conversation.stamp),false);
  h2.d.setOnlinePlayers(1);h2.d.restore(cp2);assert.equal(h2.d.conversation,null);
  const ledger=new AuthorityLedger();const s=ledger.issue('k');ledger.revoke('k');
  assert.equal(ledger.valid(s),false);assert.equal(ledger.valid({key:'k',generation:s.generation}),false);
  assert.equal(ledger.valid({key:'k'}),false);
});

test('fresh sessions cannot revive a foreign checkpoint and revocation precedes look',async()=>{
  const a=harness(),b=harness();await a.tick();await b.tick();
  const cp=a.d.checkpoint(),local=b.d.checkpoint();a.d.finish();b.d.restore(cp);
  assert.equal(b.d.conversation,null);
  assert.equal(b.d.ledger.valid(local.conversation.stamp),false);
  b.d.setOnlinePlayers(0);b.d.setOnlinePlayers(1);b.d.restore(local);
  assert.equal(b.d.conversation,null);
  const h=harness();await h.tick();h.d.ledger.revoke(h.d.conversation.stamp.key);
  h.acts.length=0;h.speech.length=0;h.time(6000);await h.tick();
  assert.deepEqual(h.acts,[]);assert.deepEqual(h.speech,[]);
  assert.equal(h.d.conversation,null);
});

test('whole-intent Evidence cannot ground host move fields',()=>{
  const h=harness();
  const intent={...tagEvidence('chat','source'),villager:'h_tavi',landmark:'Forge'};
  assert.equal(groundMove(intent,{villagers,landmarks}).reason,'evidence_not_policy');
  assert.equal(h.d.proposeMove(intent).acted,false);
  assert.deepEqual(h.acts,[]);assert.deepEqual(h.speech,[]);
});

test('expired presence during restore permanently revokes the checkpoint grant',async()=>{
  const h=harness({presenceTtlMs:100});await h.tick();
  const cp=h.d.checkpoint();assert.ok(cp.conversation);
  h.time(101);h.d.restore(cp);
  assert.equal(h.d.conversation,null);assert.equal(h.d.ledger.valid(cp.conversation.stamp),false);
  h.d.setOnlinePlayers(1);h.d.restore(cp);assert.equal(h.d.conversation,null);
});

test('restore rebuilds only reviewed history and rejects tainted/malformed entries',async()=>{
  for(const mutate of [
    c=>{c.history[0].speaker=tagEvidence('chat','Tavi');},
    c=>{c.history[0].note='untrusted prompt prose';},
    c=>{c.history[0].speaker='Unknown';},
    c=>{c.history=null;}, c=>{c.pair=null;},
    c=>{c.history[0].line=['forge'];},
    c=>{c.history[0].line={toString:0};},
    c=>{c.pair.reverse();},
  ]) {
    const h=harness();await h.tick();const cp=h.d.checkpoint();mutate(cp.conversation);
    assert.doesNotThrow(()=>h.d.restore(cp));assert.equal(h.d.conversation,null);
    assert.equal(h.d.ledger.valid(cp.conversation.stamp),false);
  }
  const h=harness();await h.tick();const cp=h.d.checkpoint();h.d.restore(cp);
  assert.deepEqual(h.d.conversation.history,[{speaker:'Tavi',line:'forge'}]);
  cp.conversation.history[0].speaker='Unknown';
  assert.equal(h.d.conversation.history[0].speaker,'Tavi');
});

test('reply-filter provenance refuses Evidence-tagged inputs and revoked grants',()=>{
  const ctx={owner:'p_1',custody:'c',available:true,villager:'h_tavi',click:'k',ops:['villager.say_local'],policy:{data_class:'minor',owner_online:true,reply_allowed:true}};
  const act={kind:'villager.say_local',body:'h_tavi',payload:{text:dialogue.forge}};
  assert.throws(()=>grantHostVillageText('/r',{...act,payload:{text:dialogue.forge,note:tagEvidence('sign','x')}},ctx),/evidence cannot grant/);
  assert.throws(()=>grantHostVillageText('/r',act,{...ctx,owner:derive([tagEvidence('chat','p')],'p_1')}),/evidence cannot grant/);
  const ledger=new AuthorityLedger(),stamp=ledger.issue('conversation:1');
  const g=grantHostVillageText('/r',act,ctx,{ledger,stamp});
  assert.equal(claimHostText('/r','p_1',g.action,ctx),'village');
  const g2=grantHostVillageText('/r',act,ctx,{ledger,stamp});ledger.revoke('conversation:1');
  assert.equal(claimHostText('/r','p_1',g2.action,ctx),'invalid');
  assert.throws(()=>grantHostVillageText('/r',act,ctx,{ledger,stamp}),/revoked village authority/);
  g.release();g2.release();
});
