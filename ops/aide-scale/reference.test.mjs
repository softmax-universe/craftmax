import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {ReferenceAdapter,translate,offsetFor,checkedResult} from './reference.mjs';
import {auditReference} from './verify-reference.mjs';
import {HISTORICAL_WIRE,validateHistoricalHeard} from './historical-heard.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
const historical={wireRevision:HISTORICAL_WIRE};
import {initialMemory,step} from '../../minds/core/index.js';
import {jobFor,whenHelperIdle} from './contract.mjs';
import {stage} from './admission.mjs';
test('expired reference I/O cannot issue the next destructive reset or chat',async()=>{
  const bridge=new ReferenceAdapter(),controller=new AbortController(),effects=[];
  bridge.c={violations:[],closed:null,close(){},act(){effects.push('goto');}};
  bridge.r={async run(){effects.push('clear');controller.abort(new Error('fixture stop'));},close(){}};
  bridge.mapping=[{offset:offsetFor(0),body:'actual',logical:'h_0'}];bridge.owners=[{client:{quit(){}},async say(){effects.push('chat');}}];
  await assert.rejects(bridge.instruction(0,'r0',0,{signal:controller.signal}),/fixture stop/);
  assert.deepEqual(effects,['clear']);assert.deepEqual(bridge.instructions,[]);assert.equal(bridge.stopped,true);await bridge.close();
});
test('teardown timeout always permits immediate transport shutdown',async()=>{
  const bridge=new ReferenceAdapter(),effects=[],rows=[];
  bridge.c={close(){effects.push('connector');}};bridge.r={close(){effects.push('rcon');}};
  bridge.owners=[{async logOff(){return new Promise(()=>{});},pending:{abort(){effects.push('pending');}}}];
  try{await assert.rejects(stage('teardown',10,rows,signal=>bridge.close({signal})),/fixture deadline/);}
  finally{bridge.stop();}
  assert.equal(rows[0].status,'failed');assert.ok(effects.includes('connector')&&effects.includes('rcon')&&effects.includes('pending'));
});
test('cleanup is bounded to eight independent owner sockets and logs off every owner',async()=>{
  const bridge=new ReferenceAdapter();let active=0,peak=0,closed=0;
  bridge.c={close(){}};bridge.r={close(){}};
  bridge.owners=Array.from({length:300},()=>({async logOff(){
    active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));active--;closed++;
  }}));
  await bridge.close();assert.equal(closed,300);assert.equal(peak,8);assert.equal(active,0);assert.equal(bridge.stopped,true);
});
test('cleanup fences late policy mutations before an owner can finish logging off',async()=>{
  const bridge=new ReferenceAdapter(),effects=[];let finish;
  bridge.c={violations:[],closed:null,close(){effects.push('disconnect');},act(){effects.push('action');throw new Error('must not dispatch');}};
  bridge.r={close(){}};bridge.owners=[{logOff:()=>new Promise(r=>finish=r)}];
  const closing=bridge.close();await new Promise(r=>setImmediate(r));
  assert.equal(typeof finish,'function');
  await assert.rejects(bridge.action({kind:'mc.goto'},0,'h_0','r0'),/cancelled/);
  assert.deepEqual(effects,['disconnect']);finish();await closing;
});
test('overlapping helper job cannot reset blocks, issue goto or send chat',async()=>{
  const jobs=new Map([['r0:h_0',{}]]),effects=[];
  const instruction=async()=>{effects.push('clear blocks','reset goto','owner chat');};
  await assert.rejects(whenHelperIdle(jobs,'r0:h_0',instruction),/overlapping/);assert.deepEqual(effects,[]);
  jobs.delete('r0:h_0');await whenHelperIdle(jobs,'r0:h_0',instruction);assert.equal(effects.length,3);
});
test('real Paper bridge: two claimed bodies, owner chat, actions, blocks and operator audit',{skip:!process.env.CRAFTMAX_REAL_REFERENCE_BRIDGE,timeout:90000},async t=>{
  const bridge=new ReferenceAdapter();t.after(()=>bridge.close());await bridge.open(2);
  assert.ok(bridge.owners.every(o=>o.bot.physicsEnabled===false&&o.bot.settings.viewDistance===2));
  for(let i=0;i<2;i++){
    await bridge.instruction(i,'r0',0);const body=`h_${i}`;let memory=initialMemory(body),event={kind:'job.start',body,payload:jobFor(`r0-${i}-0`)};
    for(let index=0;index<5;index++){
      const result=step(event,memory);memory=result.memory;assert.equal(result.actions.length,1);
      const action=result.actions[0],outcome=await bridge.action(action,index,body,'r0');
      event={kind:'mc.result',body,correlation_id:action.correlation_id,payload:outcome};
    }
    const done=step(event,memory);assert.deepEqual(done.actions,[]);assert.equal(done.memory.job.status,'done');
  }
  await bridge.verifyRound(2,'r0',0);assert.equal(bridge.receipts.length,10);assert.equal(bridge.audit.length,10);assert.equal(bridge.views.length,6);
});
const bounded=()=>JSON.parse(gunzipSync(readFileSync(new URL('../../docs/evidence/aide-scale/bounded-admission-smoke.json.gz',import.meta.url))));
test('bounded current-wire recordings audit all receipts, stages and reservations',()=>{
  assert.equal(auditReference(bounded()).jobs,8);
  const rounds=JSON.parse(gunzipSync(readFileSync(new URL('../../docs/evidence/aide-scale/bounded-admission-rounds.json.gz',import.meta.url))));
  assert.equal(auditReference(rounds).jobs,4);
  const timedOut=JSON.parse(gunzipSync(readFileSync(new URL('../../docs/evidence/aide-scale/bounded-admission-timeout.json.gz',import.meta.url))));
  assert.equal(timedOut.status,'failed');assert.match(timedOut.error,/setup-0.*fixture deadline/);assert.throws(()=>auditReference(timedOut));
});
test('bounded audit refuses missing provenance, queue erasure, overbooking and stage forgery',()=>{
  for(const mutate of [
    d=>delete d.sourceHashes['admission.mjs'],
    d=>d.stages.pop(),
    d=>d.stages[0].status='failed',
    d=>d.parameters.preparations=1,
    d=>d.parameters.concurrency=1,
    d=>d.stages.find(s=>s.stage.startsWith('prepare-')).started=0,
    d=>d.stages.find(s=>s.stage.startsWith('prepare-')).ended=0,
    d=>d.stages[0].timeoutMs=1,
    d=>d.stages[0].wallMs=0,
    d=>d.stages.find(s=>s.stage==='verify-0').started=1,
    d=>{const verify=d.stages.find(s=>s.stage==='verify-0');verify.ended=verify.started;verify.wallMs=0;},
    d=>d.stages.find(s=>s.stage.startsWith('prepare-')).stage='unknown',
  ]){const data=bounded();mutate(data);assert.throws(()=>auditReference(data));}
});
const read=()=>JSON.parse(gunzipSync(readFileSync(new URL('../../docs/evidence/aide-scale/reference-smoke.json.gz',import.meta.url))));
test('reference bridge uses reversible translations without inventing evidence',()=>{
  const value={pos:{x:4,y:64,z:1},changed:[{pos:{x:1,y:64,z:1},from:'stone',to:'air'}],held:{count:1}};
  for(const i of [0,19,20,299]){const offset=offsetFor(i);assert.deepEqual(translate(translate(value,offset),offset,-1),value);}
  assert.throws(()=>offsetFor(-1));assert.throws(()=>checkedResult({id:'wrong',result:{status:'done'}},'wanted'));
  for(const result of [undefined,{status:'failed'},{status:'timed_out'},{status:'rejected'}])assert.throws(()=>checkedResult({id:'a',result},'a'));
});
test('reference bridge refuses an unacknowledged destructive world reset',async()=>{
  const previous=process.env.AIDE_SCALE_DISPOSABLE_WORLD;delete process.env.AIDE_SCALE_DISPOSABLE_WORLD;
  try{await assert.rejects(new ReferenceAdapter().open(2),/disposable-world consent/);}finally{if(previous!==undefined)process.env.AIDE_SCALE_DISPOSABLE_WORLD=previous;}
});
test('actual reference smoke receipts audit without a capacity verdict',()=>{
  const result=auditReference(read(),historical);assert.deepEqual(result.helpers,[2]);assert.equal(result.jobs,4);assert.equal(result.actions,20);assert.equal(result.steps,24);assert.match(result.capacityVerdict,/NOT ASSESSED/);
});
test('historical evidence requires explicit pinned wire mode; live validation stays strict',()=>{
  const data=read(),before=JSON.stringify(data),heard=data.referenceRuns[0].evidence.instructions[0].heard;
  assert.equal(validateHistoricalHeard(heard),true);
  assert.equal(validateMessage('to_runtime',heard).ok,false);
  assert.throws(()=>auditReference(data));
  assert.throws(()=>auditReference(data,{wireRevision:'unknown'}),/unknown wire revision/);
  assert.equal(auditReference(data,historical).wireRevision,HISTORICAL_WIRE);
  assert.equal(JSON.stringify(data),before,'historical observations must remain untouched');
  const badJar=read();badJar.referenceRuns[0].evidence.provenance.adapterJarSha256='0'.repeat(64);
  assert.throws(()=>auditReference(badJar,historical));
  const current=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.heard.json',import.meta.url))).message;
  assert.equal(validateMessage('to_runtime',current).ok,true);
  assert.equal(validateHistoricalHeard(current),false,'no automatic contract mixing');
  for(const mutate of [m=>m.id='request',m=>m.jsonrpc='1.0',m=>m.params.data.player='bad',m=>m.params.data.text='',m=>m.params.data.extra=true]){
    const invalid=structuredClone(heard);mutate(invalid);assert.equal(validateHistoricalHeard(invalid),false);
  }
});
test('reference auditor rejects wrong identity, missing views, forged outcomes, timing and CPU',()=>{
  for(const mutate of [
    d=>d.referenceRuns[0].evidence.mapping[1].body=d.referenceRuns[0].evidence.mapping[0].body,
    d=>d.referenceRuns[0].evidence.receipts.pop(),
    d=>d.referenceRuns[0].evidence.instructions[0].heard.params.data.player='wrong',
    d=>d.referenceRuns[0].evidence.receipts[0].response.result.code='pretended',
    d=>d.referenceRuns[0].evidence.audit[0].result.code='pretended',
    d=>d.referenceRuns[0].evidence.views.pop(),
    d=>d.raw[0].runtimeStepMs[0]+=100,
    d=>d.runs[0].cgroupCpuMs=0,
    d=>d.status='failed',
    d=>d.raw[0].runtimeStepMs.push(...Array(10000).fill(0)),
    d=>d.raw[0].stepEndToEndMs.push(...Array(10000).fill(0)),
    d=>d.raw[0].actionTimes.pop(),
    d=>{const item=d.raw[0];item.due=item.sent;item.queueMs=0;item.endToEndMs=item.received-item.due;item.runtimeStepMs[0]=item.actionTimes[0]-item.due;item.stepEndToEndMs[0]=item.runtimeStepMs[0];},
    d=>{const item=d.raw[0];item.entered=item.finished=item.received;item.startMs=item.entered-item.sent;},
    d=>delete d.referenceRuns[0].evidence.mapping[0].uuid,
    d=>d.referenceRuns[0].evidence.instructions[0].reset.result.status='failed',
    d=>d.referenceRuns[0].evidence.views.find(v=>v.inventory).tick=-1,
    d=>d.referenceRuns[0].evidence.views.forEach(v=>v.at=0),
    d=>d.referenceRuns[0].evidence.instructions[0].heard.method='mc.stuck',
    d=>{for(const item of d.raw)for(const sample of item.samples)sample.ms=1e9;d.runs[0].reducerMs={p50:1e9,p99:1e9};},
    d=>d.referenceRuns[0].evidence.instructions[0].heard.params.at=0,
    d=>d.referenceRuns[0].evidence.instructions[1].heard.params.seq=d.referenceRuns[0].evidence.instructions[0].heard.params.seq,
    d=>d.referenceRuns[0].evidence.audit[0].at=0,
    d=>d.referenceRuns[0].evidence.audit[0].session='unrelated',
    d=>d.runs[0].backendWaitedCpuMs=-1,
    d=>d.raw[0].samples[0].cpuUs=-1,
    d=>d.referenceRuns[0].evidence.instructions.find(v=>v.logical==='h_0'&&v.tick===1).preparing=d.raw.find(v=>v.job==='r0-0-0').received-1,
    d=>{d.raw=[];d.runs=[];d.referenceRuns=[];d.parameters.populations=[];},
    d=>d.referenceRuns[0].evidence.instructions[0].preparing=1,
    d=>{const instruction=d.referenceRuns[0].evidence.instructions[0];instruction.reset={id:instruction.reset.id,result:{status:'done',code:'arrived'}};},
    d=>d.peakConcurrentJobs=0,
    d=>d.runs[0].fixtureCpuMs=-1,
    d=>d.sourceHashes={},
  ]){const data=read();mutate(data);assert.throws(()=>auditReference(data,historical));}
});
test('real Paper + real sandbox smoke (two persistent logical helpers, two rounds)',{skip:!process.env.AIDE_SCALE_REFERENCE,timeout:120000},()=>{
  assert.ok(process.env.AIDE_SCALE_HARNESS);const work=mkdtempSync(join(process.env.TMPDIR,'aide-ref-test-')),out=join(work,'result.json');
  const child=spawnSync(process.execPath,[new URL('./run.mjs',import.meta.url).pathname,`--harness=${resolve(process.env.AIDE_SCALE_HARNESS)}`,'--adapter=reference','--populations=2','--rounds=2','--period-ms=20000',`--work=${work}`,`--out=${out}`],{encoding:'utf8',timeout:110000});
  assert.equal(child.status,0,child.stdout+'\n'+child.stderr);assert.equal(auditReference(JSON.parse(readFileSync(out))).jobs,4);
});
