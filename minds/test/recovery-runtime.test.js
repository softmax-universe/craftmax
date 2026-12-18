import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ObservedJobRuntime} from '../memory/recovery.js';
import {configuration,endpoint,body} from '../test-support/recovery-endpoint.js';
const worker=fileURLToPath(new URL('../test-support/recovery-worker.js',import.meta.url));
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'craftmax-recovery-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const runtime=root=>new ObservedJobRuntime(root,body,{authorize:()=>true});
function run(root,kind,ep,kill) {
  return new Promise((resolve,reject)=>{
    const child=fork(worker,[],{stdio:['ignore','pipe','pipe','ipc']});let final,stderr='',error;
    const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('worker timeout'));},20000);
    child.stderr.on('data',b=>stderr+=b);
    child.on('message',m=>{
      try {
        if(m.action)child.send(ep.apply(m.action));
        else if(m.state)child.send(ep.state());
        else if(m.error)error=new Error(m.error);
        else final=m;
      }catch(e){error=e;child.kill('SIGKILL');}
    });
    child.once('error',reject);
    child.once('exit',(code,signal)=>{clearTimeout(timer);if(error)reject(error);else resolve({code,signal,final,stderr});});
    child.send({...configuration(kind),root,kill});
  });
}
for(const kind of ['build','haul','mine','move-block','collect','come','follow','wait','give'])test(`durable process recovery: ${kind}, real SIGKILL without endpoint dedup`,{timeout:180000},async t=>{
  const baseline=endpoint(kind),done=await run(temp(t),kind,baseline);
  assert.equal(done.code,0,done.stderr);assert.ok(done.final);
  assert.equal(done.final.final.core.job.status,kind==='give'?'unsupported':kind==='follow'?'stopped':'done');
  // Every actual dispatch has both an unsent and committed-but-uncheckpointed
  // kill, including the final reply. Twenty seeded cuts sample short jobs with
  // replacement rather than pretending they have twenty distinct actions.
  let seed=56;const count=done.final.dispatches;
  assert.ok(count>0);
  for(let trial=0;trial<20;trial++)for(const stage of ['dispatch-before','receipt-before']) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;const index=seed%count+1;
    const root=temp(t),ep=endpoint(kind),killed=await run(root,kind,ep,{stage,index});
    assert.equal(killed.signal,'SIGKILL',`${kind} ${stage}/${index}: ${killed.stderr}`);
    const pending=runtime(root).snapshot().outbox.map(a=>a.correlation_id),prior=ep.sent.length;
    const recovered=await run(root,kind,ep);
    assert.equal(recovered.code,0,recovered.stderr);assert.ok(recovered.final);
    assert.deepEqual(ep.result(),baseline.result(),`${kind} ${stage}/${index}`);
    assert.deepEqual(recovered.final.final.outcome,done.final.final.outcome,'settled outcome survives route lifecycle changes');
    assert.ok(ep.sent.slice(prior).every(a=>!pending.includes(a.correlation_id)),'old outbox discarded, never replayed');
    if(ep.sent.length>prior)assert.equal(ep.sent[prior]?.kind,'mc.stop','fresh stop before work');
  }
  t.diagnostic(`${kind}: 20 seeded cuts x 2 real process kill stages; same final fixture world/holdings, zero replay IDs. NOT Paper.`);
});
test('SIGKILL on every checkpoint publication boundary preserves old or new intent and fixed goals',{timeout:180000},async t=>{
  const kind='haul',baseline=endpoint(kind),done=await run(temp(t),kind,baseline);
  for(const stage of ['save-before','save-after'])for(let index=1;index<=done.final.saves;index++) {
    const root=temp(t),ep=endpoint(kind),killed=await run(root,kind,ep,{stage,index});
    assert.equal(killed.signal,'SIGKILL',`${stage}/${index}`);
    const resumed=await run(root,kind,ep);assert.equal(resumed.code,0,resumed.stderr);
    assert.deepEqual(ep.result(),baseline.result(),`${stage}/${index}`);
  }
});
function started(t,kind='move-block') {
  const root=temp(t),rt=runtime(root),c=configuration(kind);
  rt.connect(c.admission);rt.accept({body,kind:c.context.kind,payload:c.context.payload});rt.accept({...c.event,body});
  return {root,rt,c};
}
test('reopen is fenced until fresh connect; authority callback is mandatory; legacy not migrated',async t=>{
  const {root,rt}=started(t);const pending=rt.snapshot();
  assert.throws(()=>new ObservedJobRuntime(root,body),/authority/);
  const reopened=runtime(root);await assert.rejects(reopened.drain(()=>assert.fail('never send')),/fresh/);
  assert.deepEqual(reopened.snapshot(),pending);
  await assert.rejects(rt.drain(async()=>{throw new Error('wire lost');}),/wire lost/);
  assert.equal(rt.connected,false);assert.equal(rt.snapshot().outbox.length,0);
  const legacy=runtime(temp(t));const s=legacy.snapshot();s.core.job={kind:'move-block',status:'running'};legacy.store.save(s);
  assert.throws(()=>runtime(path.dirname(legacy.store.directory)),/legacy checkpoint/);
});
test('failed/invalid delivery never retries until new route and current authority is checked each time',async t=>{
  const {rt,c}=started(t);let sends=0;
  await assert.rejects(rt.drain(async()=>{sends++;return {body:'wrong'};}),/invalid delivery/);
  await assert.rejects(rt.drain(()=>{sends++;}),/fresh/);assert.equal(sends,1);
  rt.connect(c.admission);rt.authorize=()=>false;
  await assert.rejects(rt.drain(()=>assert.fail('revoked send')),/authorization/);
  assert.equal(rt.connected,false);
});
test('terminal interrupt during await durably wins over late success and cannot reconnect',async t=>{
  const {root,rt,c}=started(t);let release;
  const pending=rt.drain(a=>new Promise(resolve=>{release=()=>resolve({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});}));
  rt.interrupt('body.gone');const stopped=rt.snapshot();release();
  await assert.rejects(pending,/interrupted/);assert.deepEqual(rt.snapshot(),stopped);
  assert.throws(()=>runtime(root).connect(c.admission),/terminal/);
});
test('persistence failure after effect poisons current host, fresh host observes rather than retries',async t=>{
  const {rt,root,c}=started(t),ep=endpoint('move-block');let writes=0;
  const save=rt.store.save.bind(rt.store);
  rt.store.save=s=>{if(++writes===2)throw new Error('fsync failed');return save(s);};
  await assert.rejects(rt.drain(a=>ep.apply(a)),/fsync failed/);
  await assert.rejects(rt.drain(()=>assert.fail('poisoned send')),/persistence failed/);
  assert.throws(()=>rt.connect(c.admission),/persistence failed/);
  const recovered=await run(root,'move-block',ep);assert.equal(recovered.code,0,recovered.stderr);
});
test('live state hazard supersedes pending mutation and late success cannot resurrect it',async t=>{
  const {rt}=started(t),ep=endpoint('move-block');let release,first=true;
  const drained=rt.drain(a=>{
    if(a.kind==='mc.dig'&&first){first=false;return new Promise(resolve=>{release=()=>resolve({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'cancelled',code:'interrupted',evidence:{}}});});}
    if(a.kind==='mc.stop'&&release)release();
    return ep.apply(a);
  });
  for(let n=0;n<100&&!release;n++)await new Promise(resolve=>setTimeout(resolve,1));
  assert.ok(release);
  rt.observe({scan:[{pos:{x:1,y:78,z:0},block:'minecraft:lava'}],entities:[{name:'PRIVATE'}]});
  await drained;
  assert.equal(rt.snapshot().core.job.status,'needs-help');assert.equal(ep.sent.filter(a=>a.kind==='mc.place').length,0);
  assert.equal(JSON.stringify(rt.snapshot()).includes('PRIVATE'),false);
  assert.equal(ep.sent.filter(a=>a.kind==='mc.dig').length,0,'out-of-band stop cancels unresolved dig, not after its effect');
});
test('owner wait preempts an unresolved task through independent stop and retains consumed IDs',{timeout:2000},async t=>{
  const {rt}=started(t,'collect'),ep=endpoint('collect');let cancel;
  const drained=rt.drain(a=>{
    if(a.kind==='mc.dig')return new Promise(resolve=>{cancel=()=>resolve({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'cancelled',code:'interrupted',evidence:{}}});});
    return ep.apply(a);
  });
  for(let n=0;n<100&&!cancel;n++)await new Promise(resolve=>setTimeout(resolve,1));
  assert.ok(cancel);
  rt.accept({kind:'job.start',body,payload:{id:'owner-wait',kind:'wait',params:{}}});
  await drained;
  assert.equal(rt.snapshot().core.job.kind,'wait');assert.equal(rt.snapshot().outcome.status,'done');
  assert.ok(rt.snapshot().core.seenJobs.includes('durable-collect'));
  assert.equal(ep.mutations.length,0);
  const settled=rt.snapshot();cancel();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(rt.snapshot(),settled,'obsolete receipt cannot change the successor');
});
test('failed independent stop wakes drain even when original delivery never resolves',{timeout:2000},async t=>{
  const {rt}=started(t,'collect');
  const drained=rt.drain(a=>a.kind==='mc.stop'?Promise.reject(new Error('stop link lost')):new Promise(()=>{}));
  const rejected=assert.rejects(drained,/stop link lost|route interrupted/);
  rt.accept({kind:'job.start',body,payload:{id:'stop-unresolved',kind:'wait',params:{}}});
  await rejected;
  assert.equal(rt.connected,false);assert.equal(rt.snapshot().outbox.length,0);
});
test('successful independent stop releases replacement work without the original receipt',{timeout:2000},async t=>{
  const {rt}=started(t,'collect'),ep=endpoint('collect');let blocked=false,lateReject;
  const drained=rt.drain(a=>{
    if(a.kind==='mc.dig'){blocked=true;return new Promise((_,reject)=>{lateReject=reject;});}
    return ep.apply(a);
  });
  for(let n=0;n<100&&!blocked;n++)await new Promise(resolve=>setTimeout(resolve,1));
  assert.ok(blocked);
  rt.accept({kind:'job.start',body,payload:{id:'replacement-come',kind:'come',params:{}}});
  await drained;
  for(let n=0;n<8&&!rt.snapshot().outcome;n++){
    rt.observe(ep.state());await rt.drain(a=>ep.apply(a));
  }
  assert.equal(rt.snapshot().core.job.kind,'come');assert.equal(rt.snapshot().outcome.status,'done');
  const stopped=ep.sent.findIndex(a=>a.kind==='mc.stop');
  assert.ok(stopped>=0);assert.ok(ep.sent.slice(stopped+1).some(a=>a.kind==='mc.goto'));
  const settled=rt.snapshot();lateReject(new Error('late obsolete failure'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(rt.snapshot(),settled);assert.equal(rt.connected,true);
});
test('authorization reentrantly revoking a route prevents the subsequent send',async t=>{
  const {rt}=started(t);
  rt.authorize=()=>{rt.interrupt();return true;};
  await assert.rejects(rt.drain(()=>assert.fail('send after route revocation')),/route interrupted/);
});
test('terminal reconnect admits a fresh job with a host-owned context epoch',async t=>{
  const {root,rt,c}=started(t,'wait'),ep=endpoint('wait');
  await rt.drain(a=>ep.apply(a));rt.interrupt();
  const reopened=runtime(root);reopened.connect(c.admission);await reopened.drain(a=>ep.apply(a));
  assert.equal(reopened.snapshot().core.remainingContext,null);
  reopened.accept({body,...c.context});
  assert.ok(reopened.snapshot().core.remainingContext);
  assert.notEqual(reopened.snapshot().core.remainingContext.session,reopened.snapshot().routeSession);
  reopened.accept({kind:'job.start',body,payload:{id:'fresh-wait',kind:'wait',params:{}}});
  await reopened.drain(a=>ep.apply(a));
  assert.deepEqual(reopened.snapshot().outcome,{jobId:'fresh-wait',status:'done'});
});
for(const stage of ['published','delivering'])test(`replacement ${stage} SIGKILL exposes durable cancellation instead of silently dropping intent`,{timeout:20000},async t=>{
  const root=temp(t),child=fork(fileURLToPath(new URL('../test-support/recovery-replacement-worker.js',import.meta.url)),[],{stdio:['ignore','ignore','pipe','ipc']});
  let stderr='';child.stderr.on('data',b=>stderr+=b);
  const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  child.send({root,stage});
  assert.deepEqual(await exit,{code:null,signal:'SIGKILL'},stderr);
  const rt=runtime(root),c=configuration('collect'),ep=endpoint('collect');
  assert.equal(rt.snapshot().core.remainingReplacement.job.id,'durable-replacement');
  rt.connect(c.admission);await rt.drain(a=>ep.apply(a));
  const s=rt.snapshot();
  assert.deepEqual(s.cancelledIntent,{jobId:'durable-replacement',status:'stopped',reason:'transport.disconnected'});
  assert.equal(s.core.remainingReplacement,null);assert.ok(s.core.seenJobs.includes('durable-replacement'));
  assert.equal(ep.sent.some(a=>a.kind==='mc.goto'),false,'cancelled successor must not execute');
  const again=runtime(root);again.connect(c.admission);await again.drain(a=>ep.apply(a));
  assert.deepEqual(again.snapshot().cancelledIntent,s.cancelledIntent,'cancellation survives later route lifecycle');
});
