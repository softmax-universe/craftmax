#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {replay,validateCompletion,quantile} from './contract.mjs';
export function auditEvidence(data){
  const near=(a,b)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.000001,`${a} != ${b}`);
  assert.equal(data.status,'complete');assert.deepEqual(data.unfinished,[]);
  assert.equal(data.harness,'c0e0b2830e883209122df6639c81f1424459fea2');
  assert.deepEqual(data.parameters.populations,[100,300,1000]);assert.ok(data.parameters.rounds>=3);assert.equal(data.parameters.periodMs,60000);
  assert.equal(data.host.logicalCpus,16);assert.equal(data.host.availableParallelism,16);
  assert.ok(data.cgroup.limits.length>=2);assert.ok(data.cgroup.limits.every(l=>l.cpuMax==='unconfigured'||l.cpuMax.startsWith('max ')),'CPU quota contaminates the result');
  const topology=Object.fromEntries(data.topology.lscpu.map(r=>[r.field,r.data]));assert.equal(topology['Thread(s) per core:'],'1');assert.equal(topology['Core(s) per socket:'],'16');
  assert.equal(data.runs.length,3);const ids=new Set();
  for(const item of data.raw){
    assert.ok(!ids.has(item.job),'duplicate job');ids.add(item.job);
    const identity=/^(r[0-9]+)-([0-9]+)-([0-9]+)$/.exec(item.job);assert.ok(identity,'bad job identity');
    assert.equal(item.run,identity[1]);assert.equal(item.body,`h_${identity[2]}`);
    validateCompletion(item,{run:item.run,body:item.body,job:item.job,index:item.trace.length,sent:item.sent});
    item.trace.forEach((entry,i)=>assert.deepEqual(entry.result,replay(entry.action,i,item.body)));
    for(const k of ['due','sent','received','entered','finished','queueMs','startMs','endToEndMs'])assert.ok(Number.isFinite(item[k])&&item[k]>=0,`invalid ${k}`);
    assert.ok(item.due<=item.sent&&item.sent<=item.entered&&item.entered<=item.finished&&item.finished<=item.received);
    near(item.queueMs,item.sent-item.due);near(item.startMs,item.entered-item.sent);near(item.endToEndMs,item.received-item.due);
    assert.equal(item.stepEndToEndMs.length,6);assert.ok(item.stepEndToEndMs.every(v=>Number.isFinite(v)&&v>=0));
    assert.ok(Math.abs(item.stepEndToEndMs.reduce((a,b)=>a+b,0)-item.endToEndMs)<.001);
  }
  const samples=data.processSamples;
  assert.ok(samples.length>2000);
  for(const [i,s] of samples.entries()){
    for(const value of [s.at,s.rootCpuTicks,s.rssBytes,s.rootRssBytes,s.cgroup.usageUs,s.cgroup.memoryBytes])assert.ok(Number.isFinite(value)&&value>=0,'missing/non-finite process counter');
    assert.ok(Number.isInteger(s.processes)&&s.processes>=2&&s.rssBytes>0&&s.cgroup.memoryBytes>0);
    if(i)assert.ok(s.at>=samples[i-1].at&&s.rootCpuTicks>=samples[i-1].rootCpuTicks&&s.cgroup.usageUs>=samples[i-1].cgroup.usageUs,'non-monotonic counter');
  }
  // The collector records a baseline immediately before each population and one
  // final sample after draining. Between runs, a fresh baseline follows that final
  // sample. Recover these windows from scheduled first-job times; do not trust totals.
  const starts=data.runs.map((_,r)=>Math.min(...data.raw.filter(x=>x.run===`r${r}`).map(x=>x.due)));
  const baselines=starts.map(start=>samples.findLastIndex(s=>s.at<=start));
  for(const [r,run] of data.runs.entries()){
    const items=data.raw.filter(x=>x.run===`r${r}`),n=data.parameters.populations[r],rounds=data.parameters.rounds;
    assert.equal(run.helpers,n);assert.equal(items.length,n*rounds);assert.equal(run.completed,run.expected);assert.equal(run.completed,items.length);assert.equal(run.verifiedZeroExits,items.length);
    for(let i=0;i<n;i++)for(let t=0;t<rounds;t++)assert.ok(ids.has(`r${r}-${i}-${t}`),'missing helper round');
    assert.equal(run.actions,items.length*5);assert.equal(run.steps,items.length*6);
    const b=baselines[r],e=r+1<baselines.length?baselines[r+1]-1:samples.length-1;
    assert.ok(b>=0&&e>b);const window=samples.slice(b+1,e+1);
    const cpuMs=(samples[e].cgroup.usageUs-samples[b].cgroup.usageUs)/1000;
    near(run.cgroupCpuMs,cpuMs);near(run.cgroupCpuCores,cpuMs/run.wallMs);near(run.cgroupCpuMsPerHelper,cpuMs/n);
    near(run.peakTreeRssBytes,Math.max(...window.map(s=>s.rssBytes)));
    near(run.peakTreeRssBytesPerHelper,run.peakTreeRssBytes/n);
    near(run.peakCgroupMemoryBytes,Math.max(...window.map(s=>s.cgroup.memoryBytes)));
    near(run.idleBackendRssBytes,samples[b].rootRssBytes);
    assert.equal(run.peakTreeProcesses,Math.max(...window.map(s=>s.processes)));
    const observedWindowMs=samples[e].at-starts[r];
    // wallMs is captured after validating memory files and building the summary.
    // Bound that bookkeeping gap (observed 4–31 ms), so paired wall/rate forgery
    // cannot turn the same cgroup CPU counters into arbitrary utilization.
    assert.ok(Number.isFinite(run.wallMs)&&run.wallMs>=observedWindowMs&&run.wallMs<=observedWindowMs+1000,'wallMs conflicts with observed sample window');
    for(const [field,values] of Object.entries({endToEndMs:items.map(i=>i.endToEndMs),stepEndToEndMs:items.flatMap(i=>i.stepEndToEndMs),startMs:items.map(i=>i.startMs),reducerMs:items.flatMap(i=>i.samples.map(s=>s.ms))})){
      near(run[field].p50,quantile(values,.5));near(run[field].p99,quantile(values,.99));
    }
    near(run.provisionedUsdPerHelperHour,data.host.hourlyUsd/n);
    assert.ok(run.cgroupCpuMs>0&&run.peakCgroupMemoryBytes>0&&run.peakTreeRssBytes>0);
  }
  assert.equal(ids.size,data.runs.reduce((s,r)=>s+r.expected,0));

  return {status:'PASS (wire-level fixture only; not the full launch gate)',helpers:data.runs.map(r=>r.helpers),jobs:ids.size,actions:data.runs.reduce((s,r)=>s+r.actions,0),steps:data.runs.reduce((s,r)=>s+r.steps,0),
    standIn:{helpers:300,physicalCores:16,stepP99LimitMs:250,scope:'recorded adapter and constant grounding; excludes real adapter and model work',gateMetric:'whole-job p99 (timestamp-derived upper bound for every nonnegative step interval)',backendOnlyPass:data.runs[1].endToEndMs.p99<250}};
}
export function readEvidence(file){const bytes=readFileSync(file);return JSON.parse(file.endsWith('.gz')?gunzipSync(bytes):bytes);}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(auditEvidence(readEvidence(process.argv[2])),null,2));
