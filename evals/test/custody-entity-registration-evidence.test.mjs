import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../../',import.meta.url);
const capture=JSON.parse(fs.readFileSync(new URL('adapter/custody/evidence/native-entity-registration-paper.json',root)));
// Retained execution at the capture's source identities, not current production qualification.
test('native helper registration artifact retains its partial scope and identical chest controls',()=>{
 assert.equal(capture.result,'partial-native-fences-with-pdc-graph');
 assert.equal(capture.productionGrants,false);assert.equal(capture.cleanupVerified,true);
 assert.equal(capture.serverSha256,'c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507');
 assert.equal(capture.observations.length,272);assert.equal(Object.keys(capture.sourceSha256).length,119);
 for(const hash of Object.values(capture.sourceSha256))assert.match(hash,/^[a-f0-9]{64}$/);
 for(const side of ['left','right'])assert.ok(capture.observations.includes(`identity-replaced=${side} contents-identical=true`));
 for(const file of ['JdkMapOwners','JdkUuidRegistryPlan','PaperEntityRegistrationPlan','WriteBoundary'])
  assert.ok(capture.sourceSha256[`adapter/custody/src/main/java/com/softmax/craftmax/custody/${file}.java`]);
});
test('actual helper ID/UUID reads retain custody while equal owning-edge and bootstrap-map attempts revoke',()=>{
 const actual=capture.observations.filter(s=>s.startsWith('native-entity-registration='));
 const held=['original-id-uuid-readers-held','original-helper-and-lookup-retained'];
 const lost=['entity','bukkitEntity','level','id','uuid','valid','removalReason','chunkStatus','updatingSectionStatus','entityLookup','world','entityById','entityByUUID','serverWorld','mostSigBits','leastSigBits'].map(s=>`${s}-identical`);
 lost.push('uuid-map-put-identical','uuid-entry-setValue-identical');
 assert.equal(actual.length,held.length+lost.length);assert.equal(actual.length,20);
 for(const [names,state] of [[held,'HELD oldValid=true'],[lost,'LOST oldValid=false']])
  for(const name of names)assert.equal(actual.filter(s=>s.startsWith(`native-entity-registration=${name} state=${state} `)).length,1,name);
 for(const [name,site] of [['uuid-map-put-identical','call:java/util/Map.put('],['uuid-entry-setValue-identical','call:java/util/Map$Entry.setValue(']])
  assert.ok(actual.find(s=>s.startsWith(`native-entity-registration=${name} `)).includes(site),name);
});
