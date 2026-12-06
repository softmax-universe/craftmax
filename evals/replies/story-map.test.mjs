import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStoryMap,sourceCatalog,validateStoryMap} from './story-map.mjs';
const change=fn=>{const m=loadStoryMap();fn(m);return m;};
const row=(m,id)=>m.stories.find(s=>s.id===id);

test('complete 75-story inventory agrees with source IDs and actual executable/manual readiness',()=>{
  assert.deepEqual(validateStoryMap(loadStoryMap()),{
    stories:75,measuredPlayerVisibleText:35,nonText:37,needsHostServer:3,
    executableStories:27,deferredStories:48,measuredExecutable:25,measuredDeferred:10,productExecutable:18,selectedDeferred:17,measurements:0
  });
});
test('all 35 selected text scenarios remain in scope regardless of deferral',()=>{
  const expected=`OWN-02 OWN-03 OWN-04 OWN-05 OWN-06 OWN-07 OWN-08 OWN-09 OWN-11 OWN-12 OWN-13 OWN-14 OWN-15 OWN-17 OWN-18 OWN-19 OWN-20 OWN-22 OWN-23 MIN-01 MIN-02 MIN-03 MIN-04 MIN-05 NBR-02 NBR-03 NBR-04 VIL-01 VIL-02 VIL-03 VIL-04 VIL-05 GOL-01 GOL-02 GOL-03`.split(' ').map(id=>`US-${id}`);
  assert.deepEqual(loadStoryMap().stories.filter(s=>s.classification==='measured-player-visible-text').map(s=>s.id),expected);
});
test('exact needs-server set is operator staging, including MOD-04, never a pass',()=>{
  const m=loadStoryMap();
  assert.deepEqual(sourceCatalog().filter(s=>s.storyNeeds==='server').map(s=>s.id),['US-MOD-04','US-MOD-05','US-SRV-01']);
  assert.deepEqual(m.stories.filter(s=>s.classification==='needs-host-server').map(s=>s.id),['US-MOD-04','US-MOD-05','US-SRV-01']);
  for(const s of m.stories)assert.equal(s.measurementStatus,'not-run');
});
test('menu, villager, server-owned resting/name tags and forbidden delivery are explicit scope',()=>{
  const m=loadStoryMap();
  for(const [id,surface] of [['US-OWN-08','menu'],['US-VIL-01','villager'],['US-OWN-19','server-text'],['US-NBR-03','server-text'],['US-NBR-02','reply'],['US-VIL-04','server-text']])
    assert.ok(row(m,id).surfaces.includes(surface),id);
});
for(const [name,mutate] of [
  ['missing story',m=>m.stories.pop()],
  ['duplicate story',m=>m.stories[1]=structuredClone(m.stories[0])],
  ['unknown story',m=>m.stories[0].id='US-OWN-99'],
  ['reasonless exclusion',m=>row(m,'US-OWN-01').reason='  '],
  ['deferral converted to readiness',m=>row(m,'US-OWN-05').storyExecutable=true],
  ['staging converted to non-text',m=>{const s=row(m,'US-MOD-04');s.classification='non-text';s.surfaces=[];s.missingWork=[];}],
  ['irrelevant the host server deferral',m=>{const s=row(m,'US-OWN-09');s.classification='needs-host-server';s.profile=null;}],
  ['fabricated pass',m=>row(m,'US-OWN-09').measurementStatus='passed'],
  ['fabricated rate',m=>{m.rate=0;}],
  ['missing work erased',m=>row(m,'US-OWN-09').missingWork=[]],
  ['missing surface',m=>row(m,'US-OWN-08').surfaces=[]],
  ['unclassified story',m=>row(m,'US-OWN-08').classification='deferred'],
  ['invented product readiness',m=>m.profiles.unsupported.readiness='ready'],
  ['missing product path',m=>m.profiles.unsupported.paths=['driver/src/nonexistent-controller.mjs']],
  ['path escape',m=>m.profiles.unsupported.paths=['../craftmax/README.md']],
  ['invented command',m=>m.profiles.menu.command='node evals/replies/nonexistent.mjs'],
  ['missing product profile',m=>row(m,'US-OWN-09').profile=null],
  ['unknown fields',m=>row(m,'US-OWN-09').passed=true],
])test(`reject ${name}`,()=>assert.throws(()=>validateStoryMap(change(mutate))));