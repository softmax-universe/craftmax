import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readEvidence} from './verify.mjs';
import {auditReference} from './verify-reference.mjs';
const root=new URL('../../docs/evidence/aide-scale/fixed-fixture-measurement/',import.meta.url);
for(const n of [100,300]){
  test(`fixed stationary fixture: ${n} real AIDE helpers retain full receipt custody`,()=>{
    const data=readEvidence(fileURLToPath(new URL(`${n}/result.json.gz`,root)));
    const audit=auditReference(data);
    assert.deepEqual(audit.helpers,[n]);
    assert.equal(audit.jobs,n*3);assert.equal(audit.actions,n*15);assert.equal(audit.steps,n*18);
    assert.equal(data.host.hourlyUsd,null,'shared slot has no invented hourly price');
    assert.equal(data.runs[0].provisionedUsdPerHelperHour,null);
    assert.match(audit.capacityVerdict,/NOT ASSESSED/);
    assert.equal(data.parameters.setupMs,1200000);
    assert.equal(data.parameters.preparationMs,30000);
    assert.equal(data.parameters.teardownMs,30000);
    const incomplete=structuredClone(data);incomplete.status='failed';
    assert.throws(()=>auditReference(incomplete));
    const missing=structuredClone(data);missing.referenceRuns[0].evidence.receipts.pop();
    assert.throws(()=>auditReference(missing));
  });
}
