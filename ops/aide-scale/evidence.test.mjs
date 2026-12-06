import test from 'node:test';
import assert from 'node:assert/strict';
import {auditEvidence,readEvidence} from './verify.mjs';
const path=new URL('../../docs/evidence/aide-scale/recorded-16core.json.gz',import.meta.url).pathname;
test('T-LOAD-aide-scale: committed 100/300/1000 backend fixture evidence is complete',()=>{
  const data=readEvidence(path),result=auditEvidence(data);
  assert.equal(result.jobs,4200);assert.equal(result.actions,21000);assert.equal(result.steps,25200);
});
test('evidence audit rejects truncated jobs and forged passing percentiles',()=>{
  const data=readEvidence(path);data.raw.pop();assert.throws(()=>auditEvidence(data));
  const changed=readEvidence(path);changed.runs[1].stepEndToEndMs.p99=0;assert.throws(()=>auditEvidence(changed));
});
test('evidence audit derives latency from timestamps, not self-reported durations',()=>{
  const data=readEvidence(path);
  for(const item of data.raw){item.endToEndMs=1;item.stepEndToEndMs=[1,0,0,0,0,0];}
  for(const run of data.runs){run.endToEndMs={p50:1,p99:1};run.stepEndToEndMs={p50:0,p99:1};}
  assert.throws(()=>auditEvidence(data));
  const queue=readEvidence(path);queue.raw[0].queueMs=1000000;assert.throws(()=>auditEvidence(queue));
});
test('evidence audit recomputes CPU/memory from finite monotonic process samples',()=>{
  for(const key of ['cgroupCpuMs','peakCgroupMemoryBytes','peakTreeRssBytes']){
    const data=readEvidence(path);data.runs[1][key]=1;assert.throws(()=>auditEvidence(data),key);
  }
  const missing=readEvidence(path);missing.processSamples[10].cgroup.usageUs=null;assert.throws(()=>auditEvidence(missing));
  const reversed=readEvidence(path);reversed.processSamples[10].cgroup.usageUs=0;assert.throws(()=>auditEvidence(reversed));
  const paired=readEvidence(path);paired.runs[1].wallMs*=1000;paired.runs[1].cgroupCpuCores/=1000;assert.throws(()=>auditEvidence(paired));
});
