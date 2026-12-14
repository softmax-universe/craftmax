import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../../',import.meta.url);
const capture=JSON.parse(fs.readFileSync(new URL('adapter/custody/evidence/native-equipment-writer-paper.json',root)));

test('empty native equipment writer capture retains partial scope, source identities and identical chest controls',()=>{
 assert.equal(capture.result,'partial-native-fences-with-pdc-graph');
 assert.equal(capture.productionGrants,false);
 assert.equal(capture.cleanupVerified,true);
 assert.equal(capture.prewarmedOwnedWorld,true);
 assert.equal(capture.serverSha256,'c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507');
 for(const hash of Object.values(capture.sourceSha256))assert.match(hash,/^[a-f0-9]{64}$/);
 for(const path of [
  'adapter/custody/src/main/java/com/softmax/craftmax/custody/PaperInventoryWriter.java',
  'adapter/custody/src/nativeProbe/java/com/softmax/craftmax/custody/NativeProbeSupport.java',
  'adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperInventory.java',
  'adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEquipmentWriterProbe.java',
  'adapter/src/conformance/java/com/softmax/craftmax/fixture/ProtectionFixture.java',
 ])assert.ok(capture.sourceSha256[path],path);
 for(const side of ['left','right'])assert.ok(capture.observations.includes(`identity-replaced=${side} contents-identical=true`));
});

test('real empty private adapter anchor consumes its original receipt; foreign equal storage attempts lose custody',()=>{
 const actual=capture.observations.filter(s=>s.startsWith('native-equipment-writer='));
 const held=['empty-real-anchor-receipt-stale-missing'];
 const lost=['default-policy-denied','equal-foreign-setter','retained-map-equal','equal-owner-edge'];
 assert.equal(actual.length,held.length+lost.length);
 for(const [names,state] of [[held,'HELD oldValid=true'],[lost,'LOST oldValid=false']])
  for(const name of names)assert.equal(actual.filter(s=>s.startsWith(`native-equipment-writer=${name} state=${state} `)).length,1,name);
 for(const [name,site] of [['equal-foreign-setter','EntityEquipment.set('],['retained-map-equal','call:java/util/Map.put('],['equal-owner-edge','call:java/lang/reflect/Field.set(']])
  assert.ok(actual.find(s=>s.startsWith(`native-equipment-writer=${name} `)).includes(site),name);
});
