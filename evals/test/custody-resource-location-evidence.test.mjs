import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Historical real execution, deliberately NOT a current production grant.
const root=new URL('../../',import.meta.url);
const raw=fs.readFileSync(new URL('adapter/custody/evidence/native-resource-location-paper.json',root));
const capture=JSON.parse(raw);
test('selected native resource-location evidence retains the historical artifact and honest scope',()=>{
 // Capture-time full source-hash verification is recorded in resource-location-scope.md.
 // These maintained checks assert the proof's behavior/scope, not a mutable source freeze.
 assert.equal(capture.result,'partial-native-fences-with-pdc-graph');
 assert.equal(capture.productionGrants,false); assert.equal(capture.cleanupVerified,true);
 assert.equal(capture.serverSha256,'c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507');
 assert.equal(capture.observations.length,252);
 assert.equal(Object.keys(capture.sourceSha256).length,110);
 for(const expected of Object.values(capture.sourceSha256)) assert.match(expected,/^[a-f0-9]{64}$/);
 assert.ok(capture.sourceSha256['adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyResourceLocationProbe.java']);
 assert.ok(capture.sourceSha256['adapter/custody/src/main/java/com/softmax/craftmax/custody/PaperResourceLocationPlan.java']);
 for(const side of ['left','right']) assert.ok(capture.observations.includes(`identity-replaced=${side} contents-identical=true`));
});
test('all four original native model profiles retain both reader grants and every selected deny control',()=>{
 const actual=capture.observations.filter(s=>s.startsWith('native-resource-location='));
 const expected=[];
 for(const item of ['STONE','DIRT','COBBLESTONE','OAK_PLANKS']) {
  for(const proof of ['original-readers-and-unrelated-held','original-prototype-and-storage-retained'])
   expected.push(`native-resource-location=${item}-${proof} state=HELD oldValid=true`);
  for(const field of ['namespace','path','path-hash','path-coder','namespace-bytes','path-bytes'])
   for(const operation of ['identical','helper-denied'])
    expected.push(`native-resource-location=${item}-${field}-${operation} state=LOST oldValid=false`);
 }
 assert.equal(actual.length,expected.length); assert.equal(expected.length,56);
 for(const prefix of expected) assert.equal(actual.filter(s=>s.startsWith(prefix+' ')).length,1,prefix);
});
