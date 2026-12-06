import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {auditReference} from './verify-reference.mjs';

test('isolated bounded300 preparation failure stays incomplete and never earns success audit',()=>{
  const d=JSON.parse(gunzipSync(readFileSync(new URL('../../docs/evidence/aide-scale/reference-bounded-failure.json.gz',import.meta.url))));
  assert.equal(d.status,'failed');
  assert.equal(d.error,'Error: prepare-r1-58-0 exceeded 30000ms fixture deadline');
  assert.equal(Object.hasOwn(d,'operatorStop'),false);
  assert.deepEqual(d.parameters.populations,[100,300]);
  assert.equal(d.parameters.rounds,3);
  assert.equal(d.runs.length,1);
  assert.deepEqual([d.runs[0].helpers,d.runs[0].completed,d.runs[0].verifiedZeroExits,d.runs[0].actions,d.runs[0].steps],[100,300,300,1500,1800]);
  assert.equal(d.raw.length,354);
  assert.equal(d.raw.filter(r=>r.run==='r1').length,54);
  assert.deepEqual(d.unfinished,['r1:h_54','r1:h_55','r1:h_56','r1:h_57']);
  const second=d.referenceRuns[1].evidence;
  assert.deepEqual(['mapping','instructions','receipts','views','audit'].map(k=>second[k].length),[300,59,281,0,0]);
  assert.equal(d.stages.find(s=>s.stage==='setup-1').status,'complete');
  const failed=d.stages.find(s=>s.stage==='prepare-r1-58-0');
  assert.equal(failed.status,'failed');assert.equal(failed.timeoutMs,30000);assert.ok(failed.wallMs>=failed.timeoutMs);
  assert.throws(()=>auditReference(d),{code:'ERR_ASSERTION'});
});
