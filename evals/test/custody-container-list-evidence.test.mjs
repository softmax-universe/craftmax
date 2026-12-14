import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../../',import.meta.url);
const capture=JSON.parse(fs.readFileSync(new URL('adapter/custody/evidence/native-container-list-paper.json',root)));
// Retained real execution at captured identities, NOT production qualification.
test('native original EMPTY container-list capture retains exact scope, source identities and ProtectionFixture replacements',()=>{
 assert.equal(capture.result,'partial-native-fences-with-pdc-graph');
 assert.equal(capture.productionGrants,false);assert.equal(capture.cleanupVerified,true);
 assert.equal(capture.prewarmedOwnedWorld,true);assert.equal(capture.probeDeadlineSeconds,180);
 assert.equal(capture.serverSha256,'c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507');
 assert.equal(capture.observations.length,286);assert.equal(Object.keys(capture.sourceSha256).length,121);
 for(const hash of Object.values(capture.sourceSha256))assert.match(hash,/^[a-f0-9]{64}$/);
 for(const side of ['left','right'])assert.ok(capture.observations.includes(`identity-replaced=${side} contents-identical=true`));
 for(const file of ['BoundaryHooks','CustodyLedger','PaperContainerGraph','PaperItemGraph','StoreTransformer','WriteBoundary'])
  assert.ok(capture.sourceSha256[`adapter/custody/src/main/java/com/softmax/craftmax/custody/${file}.java`]);
 assert.ok(capture.sourceSha256['adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyContainerListProbe.java']);
 assert.equal(capture.operations.length,6);assert.ok(capture.operations.every(([,events])=>events==='{}'));
});
test('native container readers and original-receipt helper retain custody while every equal alias and generated destination revoke',()=>{
 const actual=capture.observations.filter(s=>s.startsWith('native-container-list='));
 const held=['original-empty-list-readers-unrelated-held','exact-helper-original-receipt-stale-denial'];
 const lost=['original-list-equal','sublist-equal','reverse-list-equal','checked-synchronized-sublist-equal',
  'retained-iterator-equal','retained-subiterator-equal','retained-reverseiterator-equal','retained-checkediterator-equal',
  'original-backing-equal','generated-array-backing-equal','stream-generated-backing-equal','original-items-edge-equal'];
 assert.equal(actual.length,held.length+lost.length);
 for(const [names,state] of [[held,'HELD oldValid=true'],[lost,'LOST oldValid=false']])
  for(const name of names)assert.equal(actual.filter(s=>s.startsWith(`native-container-list=${name} state=${state} `)).length,1,name);
 for(const [name,site] of [['generated-array-backing-equal','call:java/util/List.toArray(Ljava/util/function/IntFunction;)'],
  ['stream-generated-backing-equal','call:java/util/stream/Stream.toArray(Ljava/util/function/IntFunction;)']])
  assert.ok(actual.find(s=>s.startsWith(`native-container-list=${name} `)).includes(site),name);
 assert.match(actual.find(s=>s.startsWith('native-container-list=exact-helper-original-receipt-stale-denial ')),/sequence=4 attempts=0 reason=helper commit completed$/);
});
