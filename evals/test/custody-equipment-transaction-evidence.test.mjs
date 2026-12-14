import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
const capture=JSON.parse(fs.readFileSync(new URL('adapter/custody/evidence/native-equipment-transaction-paper.json',root)));

// Historical partial capture: never relabel old observations as current-source proof.
// Later probe helpers changed NativeProbeSupport; all recorded bytes remain pinned.
const original='18eb3b45';
test('registered native session transaction retains historical consumed source and partial scope',()=>{
 const originalCapture=JSON.parse(execFileSync('git',['show',`${original}:adapter/custody/evidence/native-equipment-transaction-paper.json`],{cwd:fileURLToPath(root),encoding:'utf8'}));
 assert.deepEqual(capture,originalCapture,'preserve original observations and complete source manifest');
 for(const path of Object.keys(capture.sourceSha256)){
  const bytes=execFileSync('git',['show',`${original}:${path}`],{cwd:fileURLToPath(root)});
  assert.equal(capture.sourceSha256[path],createHash('sha256').update(bytes).digest('hex'),path);
 }
 assert.equal(capture.productionGrants,false);
 assert.equal(capture.result,'partial-native-fences-with-pdc-graph');
 assert.equal(capture.cleanupVerified,true);
 assert.equal(capture.prewarmedOwnedWorld,true);
 assert.equal(capture.serverSha256,'c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507');
 for(const path of [
  'adapter/custody/src/main/java/com/softmax/craftmax/custody/CustodyAdmission.java',
  'adapter/custody/src/main/java/com/softmax/craftmax/custody/SessionBindings.java',
  'adapter/custody/src/main/java/com/softmax/craftmax/custody/CustodySession.java',
  'adapter/custody/src/main/java/com/softmax/craftmax/custody/PaperInventoryWriter.java',
  'adapter/custody/src/nativeProbe/java/com/softmax/craftmax/custody/NativeEquipmentTransactionProbe.java',
  'adapter/custody/src/nativeProbe/java/com/softmax/craftmax/custody/NativeProbeSupport.java',
  'adapter/src/main/java/com/softmax/craftmax/adapter/paper/CustodyGuard.java',
  'adapter/src/main/java/com/softmax/craftmax/adapter/paper/CustodyTransaction.java',
  'adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperInventory.java',
  'adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEquipmentWriterProbe.java',
 ])assert.ok(capture.sourceSha256[path],`required consumed source: ${path}`);
 const proof=capture.observations.filter(s=>s.startsWith('native-equipment-writer=registered-session-task-commit-consumed '));
 assert.equal(proof.length,1);
 const match=proof[0].match(/^native-equipment-writer=registered-session-task-commit-consumed state=HELD oldValid=true sequence=(\d+) helperWrites=(\d+)$/);
 assert.ok(match);assert.ok(Number(match[1])>0);assert.ok(Number(match[2])>0);
 for(const name of ['default-policy-denied','equal-foreign-setter','retained-map-equal','equal-owner-edge'])
  assert.equal(capture.observations.filter(s=>s.startsWith(`native-equipment-writer=${name} state=LOST oldValid=false `)).length,1,name);
 for(const side of ['left','right'])assert.ok(capture.observations.includes(`identity-replaced=${side} contents-identical=true`));
});
