import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {readEvidence} from './verify.mjs';
import {auditReference} from './verify-reference.mjs';
const root=new URL('../../docs/evidence/aide-scale/isolated-confirmation/',import.meta.url);
for(const n of [100,300]){
  test(`isolated ${n}-helper recording retains unchanged full receipt audit`,()=>{
    const data=readEvidence(fileURLToPath(new URL(`${n}/result.json.gz`,root)));
    const audit=auditReference(data);
    const prior=readEvidence(fileURLToPath(new URL(`../fixed-fixture-measurement/${n}/result.json.gz`,root)));
    assert.deepEqual(data.sourceHashes,prior.sourceHashes,'same seven fixture/reducer sources as PR198');
    assert.deepEqual(audit.helpers,[n]);
    assert.equal(audit.jobs,n*3);assert.equal(audit.actions,n*15);assert.equal(audit.steps,n*18);
    assert.equal(data.host.instanceType,'c7i.8xlarge-SMT-off');
    assert.equal(data.host.logicalCpus,16);assert.equal(data.host.availableParallelism,16);
    assert.equal(data.host.hourlyUsd,1.428);
    assert.ok(data.cgroup.limits.every(l=>l.cpuMax==='unconfigured'||l.cpuMax.startsWith('max ')),
      'no finite ancestor CPU quota in the measured service');
    assert.ok(data.cgroup.limits.every(l=>['max','unconfigured'].includes(l.memoryMax)));
    assert.equal(data.parameters.setupMs,1200000);
    assert.equal(data.parameters.preparationMs,30000);
    assert.equal(data.parameters.teardownMs,30000);
    // Auditing receipts is not approving a capacity gate.
    assert.match(audit.capacityVerdict,/NOT ASSESSED/);
    const missing=structuredClone(data);missing.referenceRuns[0].evidence.receipts.pop();
    assert.throws(()=>auditReference(missing));
  });
}
test('isolated retained artifact checksums match their manifest',()=>{
  const rows=readFileSync(new URL('SHA256SUMS',root),'utf8').trim().split('\n');
  assert.ok(rows.length>=8);
  for(const row of rows){
    const match=/^([a-f0-9]{64})  ([a-zA-Z0-9_.\/-]+)$/.exec(row);
    assert.ok(match,`invalid checksum row: ${row}`);
    assert.ok(!match[2].includes('..')&&!match[2].startsWith('/'));
    const actual=createHash('sha256').update(readFileSync(new URL(match[2],root))).digest('hex');
    assert.equal(actual,match[1],match[2]);
  }
});
