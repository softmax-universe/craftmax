#!/usr/bin/env node
// Audit reference receipts. A successful smoke is explicitly not a capacity verdict.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {readEvidence} from './verify.mjs';
import {replay,validateCompletion,quantile,jobFor} from './contract.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
import {translate,offsetFor,checkedResult} from './reference.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
import {HISTORICAL_WIRE,HISTORICAL_JAR,validateHistoricalHeard} from './historical-heard.mjs';
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.000001,`${a} != ${b}`);
const unique=(values)=>assert.equal(new Set(values).size,values.length,'duplicate identity');
// Same-host Java integer epoch ms versus Node fractional epoch ms, not a performance gate.
const inWindow=(at,start,end)=>assert.ok(Number.isFinite(at)&&at>=start-5&&at<=end+5,'event/operator time outside observed receipt window');
export function auditReference(data,{wireRevision='current'}={}){
  assert.ok(wireRevision==='current'||wireRevision===HISTORICAL_WIRE,'unknown wire revision');
  const historical=wireRevision===HISTORICAL_WIRE;
  assert.equal(data.status,'complete');assert.deepEqual(data.unfinished,[]);assert.equal(data.adapter,'reference');
  assert.equal(data.harness,'c0e0b2830e883209122df6639c81f1424459fea2');
  assert.equal(data.schema,1);assert.ok(Array.isArray(data.parameters.populations)&&data.parameters.populations.length>0);unique(data.parameters.populations);
  assert.ok(Number.isSafeInteger(data.parameters.rounds)&&data.parameters.rounds>0);assert.ok(Number.isSafeInteger(data.parameters.concurrency)&&data.parameters.concurrency>0);
  const sourceFiles=['run.mjs','policy.mjs','contract.mjs','replies.json','reference.mjs','../../minds/core/index.js'];if(data.parameters.preparations!==undefined)sourceFiles.push('admission.mjs');assert.deepEqual(Object.keys(data.sourceHashes).sort(),sourceFiles.sort());for(const hash of Object.values(data.sourceHashes))assert.match(hash,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(data.parameters.periodMs)&&data.parameters.periodMs>0);
  assert.ok(Number.isSafeInteger(data.clockTicksPerSecond)&&data.clockTicksPerSecond>0);
  assert.equal(data.referenceRuns.length,data.runs.length);assert.equal(data.runs.length,data.parameters.populations.length);
  if(data.parameters.preparations!==undefined){
    for(const key of ['preparations','setupMs','preparationMs','teardownMs'])assert.ok(Number.isSafeInteger(data.parameters[key])&&data.parameters[key]>0);
    assert.equal(data.stages.length,data.parameters.populations.reduce((n,p)=>n+p*data.parameters.rounds+3,0));
    unique(data.stages.map(s=>s.stage));
    for(const s of data.stages){assert.equal(s.timeoutMs,s.stage.startsWith('prepare-')?data.parameters.preparationMs:s.stage.startsWith('teardown-')?data.parameters.teardownMs:data.parameters.setupMs);assert.equal(s.status,'complete');assert.ok(s.started>0&&s.ended>=s.started&&s.wallMs<=s.timeoutMs+1);near(s.wallMs,s.ended-s.started);}
  }
  const ids=new Set();let actions=0;
  for(const [r,run] of data.runs.entries()){
    const n=data.parameters.populations[r],rounds=data.parameters.rounds,tag=`r${r}`,e=data.referenceRuns[r].evidence;
    assert.match(e.provenance.adapterJarSha256,/^[a-f0-9]{64}$/);if(historical)assert.equal(e.provenance.adapterJarSha256,HISTORICAL_JAR);assert.equal(e.provenance.serverProperties['online-mode'],'false');
    assert.match(e.provenance.session,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    let lastSeq=-1;
    for(const instruction of e.instructions){assert.ok(Number.isSafeInteger(instruction.heard.params.seq)&&instruction.heard.params.seq>lastSeq);lastSeq=instruction.heard.params.seq;inWindow(instruction.heard.params.at,instruction.sent,instruction.received);}
    assert.ok(Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(rounds)&&rounds>0);
    assert.equal(run.helpers,n);assert.equal(e.mapping.length,n);assert.equal(e.instructions.length,n*rounds);
    assert.equal(e.receipts.length,n*rounds*5);assert.equal(e.audit.length,e.receipts.length);assert.equal(e.views.length,n*3);
    for(const key of ['body','logical','player','uuid','username'])unique(e.mapping.map(m=>m[key]));
    unique(e.receipts.map(v=>v.id));unique(e.audit.map(v=>v.id));
    const items=data.raw.filter(v=>v.run===tag);assert.equal(items.length,n*rounds);
    if(data.parameters.preparations!==undefined){
      const stages=data.stages;
      for(const name of [`setup-${r}`,`verify-${r}`,`teardown-${r}`])assert.equal(stages.filter(s=>s.stage===name).length,1);
      const setup=stages.find(s=>s.stage===`setup-${r}`),verify=stages.find(s=>s.stage===`verify-${r}`),teardown=stages.find(s=>s.stage===`teardown-${r}`);
      assert.ok(setup.ended<=run.started&&verify.started>=Math.max(...items.map(item=>item.received))&&teardown.started>=verify.ended);
      const preparations=stages.filter(s=>s.stage.startsWith(`prepare-${tag}-`));assert.equal(preparations.length,n*rounds);
      const boundaries=preparations.flatMap(s=>[[s.started,1],[s.ended,-1]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let active=0;
      for(const [,delta] of boundaries){active+=delta;assert.ok(active>=0&&active<=data.parameters.preparations);}assert.equal(active,0);
      const reservations=items.flatMap(item=>{
        const s=preparations.find(s=>s.stage===`prepare-${item.job}`);assert.ok(s);assert.ok(item.due<=s.started&&s.ended<=item.sent);
        return [[s.started,1],[item.received,-1]];
      }).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
      for(const [,delta] of reservations){active+=delta;assert.ok(active>=0&&active<=data.parameters.concurrency);}assert.equal(active,0);
    }
    assert.equal(run.completed,n*rounds);assert.equal(run.expected,n*rounds);assert.equal(run.verifiedZeroExits,n*rounds);assert.equal(run.actions,n*rounds*5);assert.equal(run.steps,n*rounds*6);
    for(let i=0;i<n;i++){
      const logical=`h_${i}`,m=e.mapping[i];assert.equal(m.logical,logical);assert.deepEqual(m.offset,offsetFor(i));
      assert.match(m.body,/^h_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);assert.match(m.player,/^p_[a-f0-9]{64}$/);assert.match(m.uuid,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);assert.equal(m.username,`Scale${String(i).padStart(4,'0')}`);
      let memory=initialMemory(logical),previousCompletion=0;
      for(let t=0;t<rounds;t++){
        const id=`${tag}-${i}-${t}`,matches=items.filter(v=>v.job===id);assert.equal(matches.length,1);assert.ok(!ids.has(id));ids.add(id);
        const item=matches[0];validateCompletion(item,{run:tag,body:logical,job:id,index:5,sent:item.sent});assert.equal(item.trace.length,5);
        for(const key of ['actionTimes','resultTimes'])assert.equal(item[key].length,5);
        for(const key of ['runtimeStepMs','stepEndToEndMs'])assert.equal(item[key].length,6);
        near(item.due,run.started+(t+i/n)*data.parameters.periodMs);
        const heard=e.instructions.filter(v=>v.logical===logical&&v.run===tag&&v.tick===t);assert.equal(heard.length,1);
        if(data.parameters.preparations!==undefined){const s=data.stages.find(s=>s.stage===`prepare-${id}`);assert.ok(s.started<=heard[0].preparing&&heard[0].received<=s.ended);}
        assert.ok(Number.isFinite(heard[0].preparing)&&item.due<=heard[0].preparing&&previousCompletion<=heard[0].preparing&&heard[0].preparing<=heard[0].sent,'helper rounds overlap or instruction precedes preparation');
        previousCompletion=item.received;
        assert.equal(heard[0].heard.method,'mc.heard');assert.equal(historical?validateHistoricalHeard(heard[0].heard):validateMessage('to_runtime',heard[0].heard).ok,true);
        assert.equal(heard[0].heard.params.body,m.body);assert.equal(heard[0].heard.params.data.player,m.player);
        assert.equal(heard[0].heard.params.data.text,`Pip, move the stone block ${tag}-${i}-${t}.`);
        assert.equal(checkedResult(heard[0].reset,`reset-${tag}-${i}-${t}`).code,'arrived');
        assert.equal(validateMessage('to_runtime',heard[0].reset,{op:'mc.goto'}).ok,true);
        assert.ok(item.due<=heard[0].sent&&heard[0].sent<=heard[0].received&&heard[0].received<=item.sent);
        assert.ok(item.sent<=item.entered&&item.entered<=item.finished&&item.finished<=item.received);
        assert.ok(item.entered<=item.actionTimes[0]&&item.resultTimes[4]<=item.finished);
        assert.ok(item.samples.reduce((sum,s)=>sum+s.ms,0)<=item.finished-item.entered+1,'serial reducer measurements exceed policy execution window');
        assert.ok(item.samples.every(s=>Number.isFinite(s.cpuUs)&&s.cpuUs>=0),'invalid reducer CPU sample');
        near(item.queueMs,item.sent-item.due);near(item.startMs,item.entered-item.sent);near(item.endToEndMs,item.received-item.due);
        let event={kind:'job.start',body:logical,payload:jobFor(id)};
        for(let a=0;a<5;a++){
          const output=step(event,memory);memory=output.memory;assert.equal(output.actions.length,1);
          const entry=item.trace[a],action=output.actions[0];assert.deepEqual(entry.action,action);replay(action,a,logical);
          const receipts=e.receipts.filter(v=>v.correlation===action.correlation_id&&v.logical===logical&&v.run===tag);assert.equal(receipts.length,1);
          const wire=receipts[0];assert.equal(wire.index,a);assert.equal(wire.method,action.kind);assert.equal(wire.body,m.body);
          assert.deepEqual(wire.args,translate(action.payload,m.offset));const result=checkedResult(wire.response,wire.id);
          assert.equal(validateMessage('to_runtime',wire.response,{op:action.kind}).ok,true);
          assert.equal(result.code,['arrived','broken','arrived','placed','shown'][a]);assert.deepEqual(entry.result,translate(result,m.offset,-1));
          const audit=e.audit.filter(v=>v.id===wire.id);assert.equal(audit.length,1);assert.equal(audit[0].helper,m.body);assert.equal(audit[0].owner,m.player);assert.equal(audit[0].op,wire.method);assert.deepEqual(audit[0].args,wire.args);assert.deepEqual(audit[0].result,result);
          assert.equal(audit[0].session,e.provenance.session);inWindow(audit[0].at,wire.sent,wire.received);
          if(a===4)assert.ok(wire.ownerReplyLines.some(l=>l.includes(action.payload.text)));
          const previous=a?item.resultTimes[a-1]:item.due;
          assert.ok(previous<=entry.actionAt&&entry.actionAt<=wire.sent&&wire.sent<=wire.received&&wire.received<=entry.resultAt);
          near(item.actionTimes[a],entry.actionAt);near(item.resultTimes[a],entry.resultAt);
          near(item.runtimeStepMs[a],entry.actionAt-previous);
          near(item.stepEndToEndMs[a],entry.actionAt-(a?item.actionTimes[a-1]:item.due));
          event={kind:'mc.result',body:logical,correlation_id:action.correlation_id,payload:entry.result};actions++;
        }
        const done=step(event,memory);memory=done.memory;assert.deepEqual(done.actions,[]);assert.equal(memory.job.status,'done');
        near(item.runtimeStepMs[5],item.received-item.resultTimes[4]);near(item.stepEndToEndMs[5],item.received-item.actionTimes[4]);
      }
      const views=e.views.filter(v=>v.logical===logical);assert.equal(views.length,3);
      const finalCompletion=Math.max(...items.filter(v=>v.body===logical).map(v=>v.received));
      assert.ok(views.every(v=>Number.isFinite(v.at)&&v.at>=finalCompletion),'terminal observations must follow completed jobs');
      if(data.parameters.preparations!==undefined){const verify=data.stages.find(s=>s.stage===`verify-${r}`);assert.ok(views.every(v=>v.at>=verify.started&&v.at<=verify.ended),'terminal observations outside verification stage');}
      for(const [pos,block] of [[{x:1,y:64,z:1},'air'],[{x:4,y:64,z:1},'stone']]){
        const v=views.find(v=>v.block===block);assert.ok(v);assert.equal(v.run,tag);assert.equal(v.tick,rounds-1);assert.deepEqual(v.pos,translate(pos,m.offset));assert.match(v.server,/Test passed/);assert.equal(v.client,block);
      }
      const inventory=views.find(v=>v.inventory);assert.ok(inventory);assert.equal(inventory.run,tag);assert.equal(inventory.tick,rounds-1);assert.equal(inventory.inventory.status,'done');assert.equal(inventory.inventory.code,'queried');assert.deepEqual(inventory.inventory.evidence.inventory,[]);
    }
    for(const [field,values] of Object.entries({endToEndMs:items.map(v=>v.endToEndMs),startMs:items.map(v=>v.startMs),stepEndToEndMs:items.flatMap(v=>v.stepEndToEndMs),runtimeStepMs:items.flatMap(v=>v.runtimeStepMs),reducerMs:items.flatMap(v=>v.samples.map(s=>s.ms))})){
      assert.ok(values.every(v=>Number.isFinite(v)&&v>=0));near(run[field].p50,quantile(values,.5));near(run[field].p99,quantile(values,.99));
    }
    const b=run.baselineSample,f=run.finalSample;assert.ok(Number.isInteger(b)&&Number.isInteger(f)&&f>b);
    const baseline=data.processSamples[b],samples=data.processSamples.slice(b+1,f+1),last=samples.at(-1);
    for(const v of [baseline.at,baseline.cgroup.usageUs,baseline.cgroup.memoryBytes,baseline.rssBytes,baseline.rootCpuTicks])assert.ok(Number.isFinite(v)&&v>=0);
    assert.ok(baseline.at<=run.started&&samples[0].at>=run.started&&last.at>=Math.max(...items.map(v=>v.received)));
    assert.ok(run.wallMs>=last.at-run.started&&run.wallMs<=last.at-run.started+1000);
    let previous=baseline;
    for(const s of samples){
      for(const v of [s.at,s.cgroup.usageUs,s.cgroup.memoryBytes,s.rssBytes,s.rootCpuTicks])assert.ok(Number.isFinite(v)&&v>=0);
      assert.ok(s.at>=previous.at&&s.cgroup.usageUs>=previous.cgroup.usageUs&&s.rootCpuTicks>=previous.rootCpuTicks&&s.processes>=2&&s.rssBytes>0&&s.cgroup.memoryBytes>0);previous=s;
    }
    near(run.cgroupCpuMs,(last.cgroup.usageUs-baseline.cgroup.usageUs)/1000);near(run.cgroupCpuCores,run.cgroupCpuMs/run.wallMs);near(run.cgroupCpuMsPerHelper,run.cgroupCpuMs/n);
    near(run.backendWaitedCpuMs,(last.rootCpuTicks-baseline.rootCpuTicks)/data.clockTicksPerSecond*1000);
    near(run.peakCgroupMemoryBytes,Math.max(...samples.map(s=>s.cgroup.memoryBytes)));near(run.peakTreeRssBytes,Math.max(...samples.map(s=>s.rssBytes)));near(run.peakTreeRssBytesPerHelper,run.peakTreeRssBytes/n);
    assert.ok(run.cgroupCpuMs>0);near(run.idleBackendRssBytes,baseline.rootRssBytes);assert.equal(run.peakTreeProcesses,Math.max(...samples.map(s=>s.processes)));
    assert.ok(Number.isFinite(run.fixtureCpuMs)&&run.fixtureCpuMs>=0);
  }
  assert.equal(data.raw.length,ids.size);
  const boundaries=data.raw.flatMap(v=>[[v.sent,1],[v.received,-1]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let active=0,peak=0;
  for(const [,delta] of boundaries){active+=delta;assert.ok(active>=0);peak=Math.max(peak,active);}assert.equal(active,0);assert.equal(data.peakConcurrentJobs,peak);assert.ok(peak>0&&peak<=data.parameters.concurrency);
  return {wireRevision,status:'PASS (reference receipt audit; not capacity or launch approval)',helpers:data.runs.map(v=>v.helpers),jobs:ids.size,actions,steps:ids.size*6,capacityVerdict:'NOT ASSESSED; evaluate the stated stand-in only with complete isolated 100/300 measurements'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(auditReference(readEvidence(process.argv[2]),{wireRevision:process.argv[3]??'current'}),null,2));
