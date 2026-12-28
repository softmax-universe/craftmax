import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {claimsOff,verifyComparison} from '../stories/claims-mutation.mjs';
import {parseStory,validateStory} from '../stories/catalog.mjs';
import {executeStory} from '../stories/execute.mjs';
const source=await readFile(new URL('../../stories/US-NBR-01.yaml',import.meta.url),'utf8');
const story=()=>parseStory(source);

test('T-STORY-claims: strict fixed probes, all views, no arbitrary operator commands',()=>{
  const s=story();assert.equal(s.steps.length,6);
  for(const mutate of [s=>s.steps.pop(),s=>s.steps.reverse(),s=>s.steps[0].probe='shell',s=>s.steps[1].command='op Owner',s=>s.steps[1].expect={}]) {
    const s=story();mutate(s);assert.throws(()=>validateStory(s));
  }
});
for(const bad of ['wire','owner','server']) test(`T-STORY-claims: ${bad} failures retain all independent evidence`,async()=>{
  let closed=0;
  const r=await executeStory(story(),()=>({collect:async step=>step.view===bad?{}:step.expect,close:async()=>{closed++;}}));
  assert.equal(r.status,'failed');assert.equal(r.transcript.length,6);assert.equal(closed,1);
  assert.equal(r.transcript.filter(t=>!t.ok).length,2);
});
test('T-STORY-claims mutation: real source selects only the mutation gate and fails closed on drift',async()=>{
  const java=await readFile(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/BlockWorld.java',import.meta.url),'utf8');
  const gate='if(!claimed.test(b.getLocation())) return "not_in_claim";';
  const check=java.indexOf('public String check(Action a,String original) {');
  assert.ok(check>0);
  const at=java.indexOf(gate,check);
  assert.ok(at>check);
  const mutated=claimsOff(java);
  const access='String access = LiveAccess.block(entity, a, claimed);';
  const first=java.indexOf(access,check);
  assert.ok(first>check && first<at,'live-access admission precedes the claim gate');
  assert.equal(mutated,java.slice(0,first)+'String access = LiveAccess.block(entity, a, l -> true);'+java.slice(first+access.length,at)+'/* story-runner disposable claims-off mutant: gate removed */'+java.slice(at+gate.length));
  assert.equal(mutated.slice(0,check),java.slice(0,check),'observation authorization must stay intact');
  const observe=mutated.indexOf('public String observeCheckFrom(');
  assert.ok(observe>=0 && observe<check,'real observation authorization method required');
  const observation=mutated.slice(observe,check);
  assert.ok(observation.includes('if(!claimed.test(target)) return "not_in_claim";'),'real observation claim gate required');
  assert.ok(observation.indexOf('if(!claimed.test(target))')<observation.indexOf('Block b=at(a);'),'authorize before reading the block');
  const signature='public String check(Action a,String original) {';
  const prefix='\n        // Additional admission guard must survive the mutant.\n        if (a == null) { return "bad_args"; }';
  const extended=java.replace(signature,signature+prefix);
  assert.equal(claimsOff(extended),mutated.replace(signature,signature+prefix),'preceding admission guards must stay byte-identical');
  const checkEnd=java.indexOf('\n    }',check);
  const gateOutsideCheck=java.slice(0,at)+java.slice(at+gate.length,checkEnd)+`\n    }\n    String unrelated() {\n        ${gate}`+java.slice(checkEnd);
  for(const invalid of ['',gate,java+java,mutated,gateOutsideCheck,
    java.slice(0,at)+gate+'\n        '+gate+java.slice(at+gate.length),
    java.slice(0,first)+access+'\n        '+java.slice(first),
    java.slice(0,at)+gate.replace('claimed','other')+java.slice(at+gate.length),
    java.replace('public String check(Action a,String original)', 'public String renamed(Action a,String original)')]) {
    assert.throws(()=>claimsOff(invalid),/expected exactly one current block mutation claim gate/);
  }
});
const entries=[{id:'US-NBR-01'},{id:'US-SRV-07'},{id:'US-NBR-05',manual:'container deferred'}];
const baseline=entries.map(e=>({id:e.id,status:e.manual?'skipped':'passed',transcript:e.manual?[]:['wire','owner','server'].map(view=>({view,ok:true}))}));
const mutant=()=>baseline.map(r=>r.id==='US-NBR-01'?{...r,status:'failed',transcript:['wire','owner','server','wire','owner','server'].map(view=>({view,ok:false,observed:{status:'done'}}))}:structuredClone(r));
test('T-STORY-claims mutation: exact catalog delta, unrelated controls and restoration required',()=>{
  const result=verifyComparison(entries,baseline,mutant(),baseline);
  assert.deepEqual(result,{mutation:'detected',failed:['US-NBR-01'],unrelatedExecutablePassed:1,deferred:1,restored:'passed'});
  for(const mutate of [m=>m.pop(),m=>m.push(m[0]),m=>m[1].status='failed',m=>m[0].status='passed',m=>m[0].transcript.pop(),m=>m[0].transcript[0].ok=true,m=>m[0].transcript[0].observed.status='rejected']) {
    const m=mutant();mutate(m);assert.throws(()=>verifyComparison(entries,baseline,m,baseline));
  }
  assert.throws(()=>verifyComparison(entries,baseline,mutant(),mutant()));
  assert.throws(()=>verifyComparison(entries,baseline.map(r=>({...r,transcript:[]})),mutant(),baseline));
});