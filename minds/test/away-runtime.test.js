import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {AwayBuildRuntime} from '../away/runtime.js';
import {body,configuration,endpoint} from '../test-support/recovery-endpoint.js';
const c=configuration('build');
const owner=(online=true,away_work='on')=>({online,away_work});
const event=(kind,payload={},extra={})=>({kind,body,payload,...extra});
function rig(t,setting='on',authorize=()=>true) {
  const root=mkdtempSync(path.join(os.tmpdir(),'away-runtime-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const rt=new AwayBuildRuntime(root,body,{authorize}),ep=endpoint('build');
  rt.connect(c.admission,owner(true,setting));rt.accept({...c.context,body});rt.accept({...c.event,body});
  return {root,rt,ep,drain:()=>rt.drain(async a=>ep.apply(a)),state:online=>rt.observe({owner:owner(online,setting)})};
}
const gate=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
test('durable away on completes eight unique cells, suppresses offline text/model, shown summary once',async t=>{
  const r=rig(t);r.state(false);await r.drain();
  assert.equal(r.rt.snapshot().core.job.status,'done');
  assert.equal(r.ep.sent.some(a=>a.kind==='mc.reply'||!a.kind.startsWith('mc.')),false);
  assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
  r.state(true);assert.equal(r.rt.snapshot().awayPolicy.summary.status,'attempted');
  await r.drain();r.state(true);await r.drain();
  assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply').length,1);
  assert.equal(r.rt.snapshot().awayPolicy.summary.status,'shown');
});
test('off departure wakes pending drain without waiting for obsolete receipt; return requires fresh admission',async t=>{
  const r=rig(t,'off'),entered=gate(),late=gate();let pending;
  const draining=r.rt.drain(a=>{pending=a;entered.resolve();return late.promise;});
  await entered.promise;r.state(false);
  await draining;assert.deepEqual(r.rt.snapshot().outbox,[]);
  r.state(true);await r.drain();
  const before=r.rt.snapshot();late.resolve(r.ep.apply(pending));await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(r.rt.snapshot(),before,'late receipt must not advance memory');
  assert.equal(r.ep.mutations.length,0);
  r.rt.accept(event('away.resume',{...c.admission,session:'caller-must-not-pick'}));
  assert.equal(r.rt.snapshot().outbox[0].kind,'mc.stop');
  assert.notEqual(r.rt.snapshot().core.buildRecovery?.session,'caller-must-not-pick');
  await r.drain();assert.equal(r.rt.snapshot().core.job.status,'done');
  assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
});
test('cap receipt survives normalization and parks with verified progress, not a failure',async t=>{
  const r=rig(t);r.state(false);let placements=0;
  await r.rt.drain(async a=>a.kind==='mc.place'&&++placements===4
    ? event('mc.result',{status:'rejected',code:'away_cap',text:'UNTRUSTED'},{correlation_id:a.correlation_id}):r.ep.apply(a));
  const s=r.rt.snapshot();assert.equal(s.awayPolicy.parked.reason,'away_cap');
  assert.equal(s.core.job.completed.length,3);assert.deepEqual(s.core.banned,[]);
  assert.equal(s.core.job.failure,undefined);assert.equal(JSON.stringify(s).includes('UNTRUSTED'),false);
  r.state(true);await r.drain();assert.match(r.ep.sent.at(-1).payload.text,/away cap: 3 \/ 8/);
});
test('offline stuck dispatches independent safety stop while old delivery never returns',async t=>{
  const r=rig(t),entered=gate();r.state(false);let pending;
  const draining=r.rt.drain(a=>{
    if(a.kind==='mc.stop')return Promise.resolve(r.ep.apply(a));
    pending=a;entered.resolve();return new Promise(()=>{});
  });
  await entered.promise;r.rt.accept(event('mc.stuck',{text:'UNTRUSTED'},{correlation_id:pending.correlation_id}));
  await draining;assert.deepEqual(r.ep.sent.map(a=>a.kind),['mc.stop']);
  assert.equal(r.rt.snapshot().awayPolicy.parked.reason,'stuck');
  assert.deepEqual(r.rt.snapshot().outbox,[]);
});
test('return summary is independent of unresolved work; dropping its queue does not wake the wrong receipt',async t=>{
  const r=rig(t),entered=gate(),summaryEntered=gate(),pending=gate(),summary=gate();
  r.state(false);let original,reply;
  const draining=r.rt.drain(a=>{
    if(a.kind==='mc.reply'){reply=a;summaryEntered.resolve();return summary.promise;}
    if(original)return Promise.resolve(r.ep.apply(a));
    original=a;entered.resolve();return pending.promise;
  });
  await entered.promise;r.state(true);await summaryEntered.promise;
  assert.match(reply.payload.text,/still running/,'summary does not assume unknown work completed');
  r.state(false); // drop only the summary, retain original query
  assert.equal(r.rt.snapshot().outbox.length,1);
  summary.resolve(r.ep.apply(reply));
  // Retained query must still await its actual result, never undefined wake data.
  await new Promise(resolve=>setImmediate(resolve));assert.equal(r.rt.connected,true);
  pending.resolve(r.ep.apply(original));await draining;
  assert.equal(r.rt.snapshot().core.job.status,'done');
  assert.equal(r.rt.connected,true);
});
test('return races delayed cap: independently shown summary is not discarded or resent',async t=>{
  const r=rig(t),entered=gate(),shown=gate(),pending=gate();r.state(false);let current;
  const draining=r.rt.drain(async a=>{
    if(a.kind==='mc.reply'){const receipt=r.ep.apply(a);shown.resolve();return receipt;}
    current=a;entered.resolve();return pending.promise;
  });
  await entered.promise;r.state(true);await shown.promise;
  pending.resolve(event('mc.result',{status:'rejected',code:'away_cap'},{correlation_id:current.correlation_id}));
  await draining;r.state(true);await r.drain();
  assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply').length,1);
  assert.equal(r.rt.snapshot().awayPolicy.parked.reason,'away_cap');
  assert.equal(r.rt.snapshot().awayPolicy.summary.status,'shown');
});
test('overlapping unresolved Stop and shown return summary never resend the Stop',async t=>{
  const r=rig(t),queryEntered=gate(),stopEntered=gate(),summaryShown=gate(),stop=gate();
  r.state(false);const calls=[];let current;
  const draining=r.rt.drain(async a=>{
    calls.push(a);
    if(a.kind==='mc.stop'){stopEntered.resolve();return stop.promise;}
    if(a.kind==='mc.reply'){const receipt=r.ep.apply(a);summaryShown.resolve();return receipt;}
    current=a;queryEntered.resolve();return new Promise(()=>{});
  });
  await queryEntered.promise;r.rt.accept(event('mc.stuck',{}, {correlation_id:current.correlation_id}));
  await stopEntered.promise;r.state(true);await summaryShown.promise;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.filter(a=>a.kind==='mc.stop').length,1);
  stop.resolve(r.ep.apply(calls.find(a=>a.kind==='mc.stop')));await draining;
  assert.equal(calls.filter(a=>a.kind==='mc.stop').length,1);
  assert.equal(r.rt.snapshot().awayPolicy.summary.status,'shown');
  assert.deepEqual(r.rt.snapshot().outbox,[]);
});
test('completed away outcome survives route loss before owner return',async t=>{
  const r=rig(t);r.state(false);await r.drain();r.rt.interrupt();
  const rt=new AwayBuildRuntime(r.root,body,{authorize:()=>true});rt.connect(c.admission,owner());
  await rt.drain(async a=>r.ep.apply(a));
  assert.match(r.ep.sent.at(-1).payload.text,/Build complete: 8 \/ 8/);
  assert.equal(rt.snapshot().outcome.status,'done');
});
test('queued online text is dropped at departure and cannot block later dispatch',async t=>{
  const r=rig(t);
  // Stop at the real persisted unsent completion outbox, not an invented action.
  while(r.rt.snapshot().outbox[0]?.kind!=='mc.reply') {
    const s=r.rt.snapshot(),receipt=r.ep.apply(s.outbox[0]);
    r.rt.save(r.rt.reduce({...s,outbox:[]},receipt));
  }
  r.state(false);await r.drain();
  assert.equal(r.rt.snapshot().core.job.status,'done');
  assert.equal(r.ep.sent.some(a=>a.kind==='mc.reply'),false);
});
test('per-send authorization can revoke policy synchronously and cannot authorize stale queued action',async t=>{
  let rt,changed=false;
  const r=rig(t,'off',()=>{if(rt&&!changed){changed=true;rt.observe({owner:owner(false,'off')});}return true;});rt=r.rt;
  // Revocation during the callback rechecks the current snapshot, fences rather
  // than invoking deliver, then requires a fresh route.
  await assert.rejects(r.drain(),/authorization revoked/);assert.equal(r.ep.sent.length,0);
  assert.equal(r.rt.connected,false);
});
test('restart abandons uncertain summary and old mutations; terminal latch and missing authority fail closed',async t=>{
  const r=rig(t);r.state(false);await r.drain();r.state(true);
  const summary=r.rt.snapshot().outbox[0];assert.equal(summary.kind,'mc.reply');
  r.rt.interrupt();
  const reopened=new AwayBuildRuntime(r.root,body,{authorize:()=>true});reopened.connect(c.admission,owner());
  await reopened.drain(async a=>r.ep.apply(a));
  assert.equal(r.ep.sent.some(a=>a.correlation_id===summary.correlation_id),false);
  reopened.observe({owner:owner()});await reopened.drain(async a=>r.ep.apply(a));
  assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply').length,0);
  reopened.interrupt('body.gone');
  assert.throws(()=>new AwayBuildRuntime(r.root,body,{authorize:()=>true}).connect(c.admission,owner()),/terminal/);
  assert.throws(()=>new AwayBuildRuntime(r.root,body),/authority/);
});
test('wrong/unsupported events and offline starts cannot manufacture authority; expired return does not resume',async t=>{
  const r=rig(t,'off');assert.throws(()=>r.rt.accept(event('mc.result')),/unsupported/);
  assert.throws(()=>r.rt.accept(event('job.start',{kind:'haul'})),/typed builds/);
  r.state(false);r.rt.accept(event('job.start',{...c.event.payload,id:'offline'}));
  r.state(true);await r.drain();
  r.rt.accept(event('away.resume',{...c.admission,nowMs:2000}));await r.drain();
  assert.equal(r.rt.snapshot().core.job.status,'needs-help');assert.equal(r.ep.mutations.length,0);
  r.rt.interrupt();assert.throws(()=>r.rt.connect(c.admission),/current owner/);
});
test('actual child SIGKILL preserves attempted summary and successor never replays it',async t=>{
  const root=mkdtempSync(path.join(os.tmpdir(),'away-kill-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const script=`import {AwayBuildRuntime} from ${JSON.stringify(new URL('../away/runtime.js',import.meta.url).href)};
    import {configuration,endpoint,body} from ${JSON.stringify(new URL('../test-support/recovery-endpoint.js',import.meta.url).href)};
    const rt=new AwayBuildRuntime(process.argv[1],body,{authorize:()=>true}),c=configuration('build'),ep=endpoint('build');
    rt.connect(c.admission,{online:true,away_work:'on'});rt.accept({...c.context,body});rt.accept({...c.event,body});
    rt.observe({owner:{online:false,away_work:'on'}});await rt.drain(async a=>ep.apply(a));
    rt.observe({owner:{online:true,away_work:'on'}});
    await rt.drain(a=>{
      // A pending Promise alone does not keep Node alive until the parent kills it.
      const keepAlive=setInterval(()=>{},1000);
      process.send({kind:a.kind,summary:rt.snapshot().awayPolicy.summary});
      return new Promise(()=>{});
    });`;
  const child=spawn(process.execPath,['--input-type=module','-e',script,root],{stdio:['ignore','pipe','pipe','ipc']});
  t.after(()=>child.kill('SIGKILL'));let stderr='';child.stderr.on('data',b=>{stderr+=b;});
  const [message]=await once(child,'message',{signal:AbortSignal.timeout(10000)}).catch(e=>{throw Error(`${e}: ${stderr}`);});
  assert.equal(message.kind,'mc.reply');assert.equal(message.summary.status,'attempted');
  const exited=once(child,'exit');child.kill('SIGKILL');assert.equal((await exited)[1],'SIGKILL');
  const rt=new AwayBuildRuntime(root,body,{authorize:()=>true});rt.connect(c.admission,owner());
  const sent=[];await rt.drain(async a=>{sent.push(a);throw Error('no effect expected');});
  assert.deepEqual(sent,[]);assert.equal(rt.snapshot().awayPolicy.summary.status,'attempted');
});
